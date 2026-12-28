package brew

import (
	"context"
	"os/exec"
	"regexp"
	"slices"
	"strings"
	"time"

	"mead/internal/procgroup"
)

// VerifyStatus is what `brew verify` found for one formula.
type VerifyStatus string

const (
	// VerifyVerified means Homebrew's signed build record matches the bottle.
	VerifyVerified VerifyStatus = "verified"
	// VerifyFailed means the record is missing or doesn't match.
	VerifyFailed VerifyStatus = "failed"
	// VerifyUnreachable means the record couldn't be fetched, usually offline.
	VerifyUnreachable VerifyStatus = "unreachable"
	// VerifyUnchecked means there's no signed bottle for this Mac to check,
	// such as a formula built from source.
	VerifyUnchecked VerifyStatus = "unchecked"
	// VerifyOtherTap means the formula isn't from homebrew/core, whose bottles
	// are the only ones Homebrew signs.
	VerifyOtherTap VerifyStatus = "otherTap"
)

// VerifyResult is one installed formula's result.
type VerifyResult struct {
	Name    string       `json:"name"`
	Version string       `json:"version"`
	Status  VerifyStatus `json:"status"`
	// Reason is Homebrew's explanation when it failed.
	Reason string `json:"reason,omitempty"`
}

// coreTap is the only tap whose bottles carry Homebrew's build attestations.
const coreTap = "homebrew/core"

// runVerify runs `brew verify` and returns everything it printed. It exits
// with an error when anything fails, which the output already says.
var runVerify = func(ctx context.Context, names []string) (string, error) {
	path, err := ResolveBrewPath()
	if err != nil {
		return "", err
	}
	cmd := exec.CommandContext(ctx, path, append([]string{"verify"}, names...)...)
	cmd.Env = Env()
	procgroup.Bound(cmd, time.Second)
	out, err := cmd.CombinedOutput()
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if _, failed := err.(*exec.ExitError); failed {
		err = nil
	}
	return string(out), err
}

// Verify checks the installed formulae against Homebrew's signed build records
// (Sigstore attestations). Only the records are fetched, not the bottles.
func Verify(ctx context.Context, pkgs []BrewPackage) ([]VerifyResult, error) {
	var core []string
	for _, p := range pkgs {
		if !p.IsCask && p.Tap == coreTap {
			core = append(core, p.Name)
		}
	}
	found := map[string]VerifyResult{}
	if len(core) > 0 {
		out, err := runVerify(ctx, core)
		if err != nil {
			return nil, err
		}
		found = parseVerify(out)
	}
	results := []VerifyResult{}
	for _, p := range pkgs {
		if p.IsCask {
			continue
		}
		r, ok := found[p.Name]
		switch {
		case p.Tap != coreTap:
			r = VerifyResult{Status: VerifyOtherTap}
		case !ok:
			r = VerifyResult{Status: VerifyUnchecked}
		}
		r.Name, r.Version = p.Name, p.Version
		results = append(results, r)
	}
	slices.SortFunc(results, func(a, b VerifyResult) int { return strings.Compare(a.Name, b.Name) })
	return results, nil
}

var (
	// A bottle's file name starts with its formula's name, then "--".
	verifiedLine   = regexp.MustCompile(`^==> (\S+?)--\S+ has a valid attestation$`)
	failedLine     = regexp.MustCompile(`^Error: Failed to verify (\S+?)--\S+ with tag \S+ due to error:$`)
	unattestedLine = regexp.MustCompile(`^Warning: (\S+?)--\S+ has no attestation`)
)

// parseVerify reads `brew verify`'s output. A formula with more than one
// bottle checked keeps its worst result.
func parseVerify(out string) map[string]VerifyResult {
	results := map[string]VerifyResult{}
	set := func(name string, r VerifyResult) {
		if old, ok := results[name]; ok && rank(old.Status) >= rank(r.Status) {
			return
		}
		results[name] = r
	}
	lines := strings.Split(out, "\n")
	for i := 0; i < len(lines); i++ {
		line := strings.TrimSpace(lines[i])
		if m := verifiedLine.FindStringSubmatch(line); m != nil {
			set(m[1], VerifyResult{Status: VerifyVerified})
		} else if m := unattestedLine.FindStringSubmatch(line); m != nil {
			set(m[1], VerifyResult{Status: VerifyUnchecked})
		} else if m := failedLine.FindStringSubmatch(line); m != nil {
			// The reason follows a blank line, up to the next blank line.
			var reason []string
			for i++; i < len(lines); i++ {
				l := strings.TrimSpace(lines[i])
				// Output on stdout and stderr can interleave.
				if l == "" && len(reason) > 0 || startsMessage(l) {
					i--
					break
				}
				if l != "" {
					reason = append(reason, l)
				}
			}
			r := VerifyResult{Status: VerifyFailed, Reason: strings.Join(reason, " ")}
			if strings.Contains(r.Reason, "could not be fetched") {
				r.Status = VerifyUnreachable
			}
			set(m[1], r)
		}
	}
	return results
}

func startsMessage(line string) bool {
	return strings.HasPrefix(line, "==> ") || strings.HasPrefix(line, "Error: ") || strings.HasPrefix(line, "Warning: ")
}

func rank(s VerifyStatus) int {
	return map[VerifyStatus]int{VerifyUnchecked: 1, VerifyVerified: 2, VerifyUnreachable: 3, VerifyFailed: 4}[s]
}
