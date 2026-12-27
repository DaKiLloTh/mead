package brew

import (
	"context"
	"errors"
	"regexp"
	"strings"
)

// PlannedInstall is one package `brew install --dry-run` says it would add.
type PlannedInstall struct {
	Name    string `json:"name"`
	Version string `json:"version,omitempty"`
	// Size is the download size as brew prints it, empty when it doesn't.
	Size   string `json:"size,omitempty"`
	IsCask bool   `json:"isCask"`
	// Dependency is true for a package that comes along with what was asked for.
	Dependency bool `json:"dependency"`
}

// InstallPlan is what `brew install --dry-run` says it would install: only
// what isn't installed yet.
type InstallPlan struct {
	Packages []PlannedInstall `json:"packages"`
}

var installHeading = regexp.MustCompile(`^==> Would install (\d+) (formulae|formula|casks|cask|dependencies|dependency)\b`)

// ParseInstallPlan reads the packages under brew's "Would install" headings.
// It reports false unless every heading is followed by as many packages as it
// announces, so a changed format is never read as a plan.
func ParseInstallPlan(out string) ([]PlannedInstall, bool) {
	var found []PlannedInstall
	missing := 0
	var kind string
	for line := range strings.SplitSeq(out, "\n") {
		line = strings.TrimSpace(line)
		if m := installHeading.FindStringSubmatch(line); m != nil {
			if missing > 0 {
				return nil, false
			}
			missing = atoi(m[1])
			kind = m[2]
			continue
		}
		if missing == 0 {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) == 0 || strings.HasPrefix(line, "==>") {
			return nil, false
		}
		p := PlannedInstall{
			Name:       strings.TrimSuffix(fields[0], ","),
			IsCask:     strings.HasPrefix(kind, "cask"),
			Dependency: strings.HasPrefix(kind, "dependenc"),
		}
		rest := fields[1:]
		if n := len(rest); n > 0 && strings.HasPrefix(rest[n-1], "(") && strings.HasSuffix(rest[n-1], ")") {
			p.Size = strings.Trim(rest[n-1], "()")
			rest = rest[:n-1]
		}
		p.Version = strings.Join(rest, " ")
		found = append(found, p)
		missing--
	}
	return found, missing == 0
}

func atoi(s string) int {
	n := 0
	for _, c := range s {
		n = n*10 + int(c-'0')
	}
	return n
}

// PlanInstall asks brew what installing these would add, without installing
// anything. Packages that are already installed aren't listed. brew may
// download small manifest files to learn the sizes.
func PlanInstall(ctx context.Context, formulae, casks []string) (InstallPlan, error) {
	plan := InstallPlan{Packages: []PlannedInstall{}}
	for _, group := range []struct {
		flag  string
		names []string
	}{{"--formula", formulae}, {"--cask", casks}} {
		if len(group.names) == 0 {
			continue
		}
		for _, n := range group.names {
			if err := ValidName(n); err != nil {
				return InstallPlan{}, err
			}
		}
		out, err := RunBrew(ctx, append([]string{"install", "--dry-run", group.flag}, group.names...)...)
		if err != nil {
			return InstallPlan{}, err
		}
		found, ok := ParseInstallPlan(out)
		if !ok {
			return InstallPlan{}, errUnreadablePlan
		}
		plan.Packages = append(plan.Packages, found...)
	}
	return plan, nil
}

// ParseBrewSize reads a size as brew prints it, such as "54.6KB", in bytes.
// It reports false when it isn't one.
func ParseBrewSize(s string) (int64, bool) {
	if s == "" {
		return 0, false
	}
	n := parseBrewSize(s)
	if n <= 0 {
		return 0, false
	}
	return int64(n + 0.5), true
}

var errUnreadablePlan = errors.New("brew's plan wasn't in a form mead can read")
