// Package security covers vulnerability scanning, Gatekeeper/
// code-signing inspection, quarantine removal, and local APFS snapshots --
// everything mead does to help a user reason about whether it's safe to
// run or remove something.
package security

import (
	"context"
	"encoding/json/v2"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"mead/internal/brew"
	"mead/internal/system"
)

// ---- CVE scanning with `brew vulns` ----
//
// `brew vulns` came with Homebrew 7, the oldest version mead supports. Older
// ones used to get a direct OSV.dev query instead, which found nothing for
// packages with known vulnerabilities and so looked like an all-clear (#235).
//
// Casks aren't covered: `brew vulns` only checks formulae.

// vulnScanTargets is the pure filtering logic behind ScanVulnerabilities:
// only installed formulae with a known version are worth checking. Casks
// are always excluded, as `brew vulns` only checks formulae.
func vulnScanTargets(pkgs []brew.BrewPackage) []brew.BrewPackage {
	var targets []brew.BrewPackage
	for _, p := range pkgs {
		if !p.IsCask && p.Installed && p.InstalledVersion != "" {
			targets = append(targets, p)
		}
	}
	return targets
}

// normalizeSeverity lower-cases and validates a severity string (as
// reported by `brew vulns --json`, e.g. "MEDIUM", "UNKNOWN") against
// VulnSeverity's known set, falling back to VulnSeverityUnknown for
// anything else -- including "", which brew vulns itself never actually
// emits (its own severity_display falls back to the literal string
// "UNKNOWN"), but which is worth handling defensively rather than
// producing a badge with no matching style.
func normalizeSeverity(s string) VulnSeverity {
	switch VulnSeverity(strings.ToLower(strings.TrimSpace(s))) {
	case VulnSeverityCritical:
		return VulnSeverityCritical
	case VulnSeverityHigh:
		return VulnSeverityHigh
	case VulnSeverityMedium:
		return VulnSeverityMedium
	case VulnSeverityLow:
		return VulnSeverityLow
	default:
		return VulnSeverityUnknown
	}
}

// ---- `brew vulns --json` ----

// brewVulnsOutput mirrors the top-level shape of `brew vulns --json`,
// authoritatively sourced from Homebrew's own vulns/output.rb
// (Output.json), not just its --help text -- see the PR description for
// the real captured output this was checked against on Homebrew 7.0.6.
type brewVulnsOutput struct {
	Findings        []brewVulnsFinding `json:"findings"`
	SkippedFormulae []string           `json:"skipped_formulae"`
}

type brewVulnsFinding struct {
	Formula         string          `json:"formula"`
	Version         string          `json:"version"`
	Tag             string          `json:"tag"`
	RepoURL         string          `json:"repo_url"`
	Vulnerabilities []brewVulnEntry `json:"vulnerabilities"`
	Patched         []brewVulnEntry `json:"patched"`
}

type brewVulnEntry struct {
	ID            string   `json:"id"`
	Severity      string   `json:"severity"`
	Summary       string   `json:"summary"`
	Aliases       []string `json:"aliases"`
	FixedVersions []string `json:"fixed_versions"`
}

// parseBrewVulnsJSON decodes `brew vulns --json`'s stdout. It's the pure
// half of scanVulnerabilitiesViaBrew: given the raw bytes, either a valid
// payload or a decode error, with no process-running involved, so it's
// exercisable directly against real captured output.
func parseBrewVulnsJSON(data []byte) (*brewVulnsOutput, error) {
	var out brewVulnsOutput
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, fmt.Errorf("parsing brew vulns output: %w", err)
	}
	return &out, nil
}

// toVulnerabilities converts brew vulns' JSON vulnerability entries to
// mead's own Vulnerability type, normalizing severity and guaranteeing
// non-nil Aliases/FixedVersions slices (so they marshal to `[]`, not
// `null`, across the Wails RPC boundary).
func toVulnerabilities(entries []brewVulnEntry) []Vulnerability {
	out := make([]Vulnerability, 0, len(entries))
	for _, e := range entries {
		aliases := e.Aliases
		if aliases == nil {
			aliases = []string{}
		}
		fixed := e.FixedVersions
		if fixed == nil {
			fixed = []string{}
		}
		out = append(out, Vulnerability{
			ID:            e.ID,
			Severity:      normalizeSeverity(e.Severity),
			Summary:       e.Summary,
			Aliases:       aliases,
			FixedVersions: fixed,
		})
	}
	return out
}

// buildVulnResults is the pure decision logic behind
// scanVulnerabilitiesViaBrew: given the packages that were actually asked
// about and brew vulns' parsed response, produce exactly one VulnResult
// per target -- including ones brew vulns didn't mention at all (nothing
// to report: clean) and ones it explicitly skipped -- rather than only
// the subset that had findings.
func buildVulnResults(targets []brew.BrewPackage, parsed *brewVulnsOutput) []VulnResult {
	findingByFormula := make(map[string]brewVulnsFinding, len(parsed.Findings))
	for _, f := range parsed.Findings {
		findingByFormula[f.Formula] = f
	}
	skipped := make(map[string]bool, len(parsed.SkippedFormulae))
	for _, s := range parsed.SkippedFormulae {
		skipped[s] = true
	}

	results := make([]VulnResult, len(targets))
	for i, p := range targets {
		// brew vulns reports tap formulae by their full name
		// ("hashicorp/tap/terraform"), while p.Name is the short name.
		f, ok := findingByFormula[p.Name]
		if !ok && p.FullName != "" {
			f, ok = findingByFormula[p.FullName]
		}
		if ok {
			results[i] = VulnResult{
				Name:    p.Name,
				Version: p.InstalledVersion,
				Open:    toVulnerabilities(f.Vulnerabilities),
				Patched: toVulnerabilities(f.Patched),
			}
			continue
		}
		results[i] = VulnResult{
			Name:    p.Name,
			Version: p.InstalledVersion,
			Open:    []Vulnerability{},
			Patched: []Vulnerability{},
			Skipped: skipped[p.Name] || skipped[p.FullName],
		}
	}
	return results
}

// errCurlTooOld is what the Security page shows when neither the system's
// curl nor Homebrew's can run the scan.
var errCurlTooOld = errors.New("Homebrew's vulnerability scan needs curl 7.82 or newer, and this system's is older. Install curl with Homebrew, then scan again")

// curlTooOld reports whether `brew vulns` failed because curl doesn't know
// --json, which curl 7.82 added. Ubuntu 22.04 and other older Linux
// distributions ship an older one.
func curlTooOld(err error) bool {
	return err != nil && strings.Contains(err.Error(), "option --json: is unknown")
}

// runVulns runs `brew vulns`. If the system's curl is too old for it, it
// tries once more with the curl formula, which Homebrew only uses for this
// when told to.
func runVulns(ctx context.Context, run func(context.Context, []string, ...string) (string, error), args []string) (string, error) {
	out, err := run(ctx, nil, args...)
	if !curlTooOld(err) {
		return out, err
	}
	out, err = run(ctx, []string{"HOMEBREW_FORCE_BREWED_CURL=1"}, args...)
	if curlTooOld(err) {
		return out, errCurlTooOld
	}
	return out, err
}

// scanVulnerabilitiesViaBrew runs `brew vulns --json` against exactly the
// given targets and turns its output into mead's own VulnResult shape.
//
// `brew vulns` exits non-zero whenever it reports any finding (open or
// patched) -- that's the answer, not a failure to report, the same
// non-zero-on-findings convention brew.BundleCheck already relies on for
// `brew bundle check`. So a non-nil error from RunBrew here isn't treated
// as fatal on its own: if stdout still decodes as brew vulns' expected
// JSON shape, that's used regardless of exit status, and only a payload
// that doesn't parse at all (brew missing, an unknown formula name, a
// network failure inside brew vulns' own OSV.dev call, etc) is reported
// as a real error.
func scanVulnerabilitiesViaBrew(ctx context.Context, targets []brew.BrewPackage) ([]VulnResult, error) {
	names := make([]string, len(targets))
	for i, p := range targets {
		names[i] = p.Name
	}
	args := append([]string{"vulns", "--json"}, names...)
	out, runErr := runVulns(ctx, brew.RunBrewWith, args)
	parsed, parseErr := parseBrewVulnsJSON([]byte(out))
	if parseErr != nil {
		if runErr != nil {
			return nil, runErr
		}
		return nil, parseErr
	}
	return buildVulnResults(targets, parsed), nil
}

var errHomebrewTooOld = errors.New("mead needs Homebrew 7 or newer to scan for vulnerabilities. Update Homebrew, then scan again")

// commandNames is brew.CommandNames, replaced in tests.
var commandNames = brew.CommandNames

// requireVulnsCommand returns an error if this Homebrew has no `brew vulns`.
// It asks Homebrew for its commands rather than comparing version numbers.
func requireVulnsCommand(ctx context.Context) error {
	names, err := commandNames(ctx)
	if err != nil {
		return err
	}
	if !slices.Contains(names, "vulns") {
		return errHomebrewTooOld
	}
	return nil
}

// ScanVulnerabilities checks installed formulae for known vulnerabilities
// with `brew vulns`. If the scan can't run, every result carries the reason
// in VulnResult.Error, so it's never mistaken for an all-clear.
func ScanVulnerabilities(ctx context.Context, pkgs []brew.BrewPackage) ([]VulnResult, error) {
	targets := vulnScanTargets(pkgs)
	if len(targets) == 0 {
		return []VulnResult{}, nil
	}

	var results []VulnResult
	err := requireVulnsCommand(ctx)
	if err == nil {
		results, err = scanVulnerabilitiesViaBrew(ctx, targets)
	}
	if err != nil {
		results = make([]VulnResult, len(targets))
		for i, p := range targets {
			results[i] = VulnResult{Name: p.Name, Version: p.InstalledVersion, Open: []Vulnerability{}, Patched: []Vulnerability{}, Error: err.Error()}
		}
	}
	return results, nil
}

// ---- Gatekeeper / code-signing inspection ----

var authorityRe = regexp.MustCompile(`(?m)^Authority=(.+)$`)
var teamIDRe = regexp.MustCompile(`(?m)^TeamIdentifier=(.+)$`)

// InspectAppSecurity runs `spctl` and `codesign` against a locally
// installed .app bundle to surface Gatekeeper/notarization status, mirroring
// (a lightweight version of) what macOS itself checks before first launch.
func InspectAppSecurity(ctx context.Context, appPath string) (*SecurityInfo, error) {
	if appPath == "" {
		return nil, fmt.Errorf("no app path to inspect")
	}
	if _, err := os.Stat(appPath); err != nil {
		return nil, fmt.Errorf("app not found at %s", appPath)
	}

	info := &SecurityInfo{AppPath: appPath}

	spctlOut, spctlErr := system.RunCmd(ctx, "spctl", "--assess", "--type", "execute", "-vv", appPath)
	info.Assessment = strings.TrimSpace(spctlOut)
	info.GatekeeperOK = spctlErr == nil

	codesignOut, _ := system.RunCmd(ctx, "codesign", "-dv", "--verbose=4", appPath)
	if m := authorityRe.FindStringSubmatch(codesignOut); m != nil {
		info.Authority = strings.TrimSpace(m[1])
		info.Signed = true
	}
	if m := teamIDRe.FindStringSubmatch(codesignOut); m != nil {
		info.TeamID = strings.TrimSpace(m[1])
	}

	xattrOut, _ := system.RunCmd(ctx, "xattr", appPath)
	info.Quarantined = strings.Contains(xattrOut, "com.apple.quarantine")

	return info, nil
}

// RemoveQuarantine strips the com.apple.quarantine flag from a trusted app,
// the same effect as right-click > Open on a downloaded app.
func RemoveQuarantine(ctx context.Context, appPath string) (string, error) {
	if appPath == "" || !strings.HasSuffix(appPath, ".app") {
		return "", fmt.Errorf("refusing to touch a path that isn't an .app bundle")
	}
	if _, err := os.Stat(appPath); err != nil {
		return "", fmt.Errorf("app not found at %s", appPath)
	}
	out, err := system.RunCmd(ctx, "xattr", "-d", "com.apple.quarantine", appPath)
	return out, err
}

// ResolveCaskAppPath finds the first /Applications/<App>.app for a cask,
// preferring the artifact list from `brew info` and falling back to the
// package's display name.
func ResolveCaskAppPath(pkg *brew.BrewPackage) string {
	for _, p := range pkg.AppPaths {
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	guess := filepath.Join("/Applications", pkg.FullName+".app")
	if _, err := os.Stat(guess); err == nil {
		return guess
	}
	return ""
}

// ResolveMasAppPath resolves a Mac App Store app's display name (as `mas
// list` reports it, e.g. "Windows App") to its installed .app bundle in
// /Applications. Unlike a cask, there's no manifest telling us the real
// filename, but in practice `mas`'s display name and the .app's own
// filename match exactly for every app checked while building this (mas
// list vs. ls /Applications: "WhatsApp" -> WhatsApp.app, "Windows App" ->
// "Windows App.app"), so that's tried first. The case-insensitive
// directory scan is a fallback for the rare case where they differ only in
// casing, not a primary strategy -- if neither matches, "" is returned
// like ResolveCaskAppPath, and the caller treats that as "no icon"
// rather than an error.
func ResolveMasAppPath(name string) string {
	guess := filepath.Join("/Applications", name+".app")
	if _, err := os.Stat(guess); err == nil {
		return guess
	}
	entries, err := os.ReadDir("/Applications")
	if err != nil {
		return ""
	}
	for _, e := range entries {
		if !e.IsDir() || !strings.HasSuffix(e.Name(), ".app") {
			continue
		}
		if strings.EqualFold(strings.TrimSuffix(e.Name(), ".app"), name) {
			return filepath.Join("/Applications", e.Name())
		}
	}
	return ""
}

// CreateLocalSnapshot creates an instant local APFS snapshot of the boot
// volume via `tmutil localsnapshot` -- a lightweight safety net before a
// destructive operation. It does not require an external Time Machine disk;
// restoring from it is a normal macOS flow (Finder > right-click a folder >
// "Browse Time Machine snapshots...", or Recovery Mode), which mead doesn't
// reimplement.
func CreateLocalSnapshot(ctx context.Context) error {
	out, err := system.RunCmd(ctx, "tmutil", "localsnapshot")
	if err != nil {
		msg := strings.TrimSpace(out)
		if msg == "" {
			msg = err.Error()
		}
		return fmt.Errorf("couldn't create a local snapshot: %s", msg)
	}
	return nil
}
