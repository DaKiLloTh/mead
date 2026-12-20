package brew

import (
	"context"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// PlannedUpgrade is one package an upgrade would change.
type PlannedUpgrade struct {
	Name string `json:"name"`
	From string `json:"from"` // empty when it would be newly installed
	To   string `json:"to"`
	Size string `json:"size"` // download size as brew prints it, empty when unknown
	// Snoozed marks a package that's snoozed but needed by the others.
	Snoozed bool `json:"snoozed"`
}

// UpgradePlan is what `brew upgrade --dry-run` says it would do.
type UpgradePlan struct {
	Packages []PlannedUpgrade `json:"packages"` // what was asked for
	Needed   []PlannedUpgrade `json:"needed"`   // what comes along with it
	Download string           `json:"download"` // total of the known sizes
	// Raw is brew's own text, set only when it couldn't be read as a plan.
	Raw string `json:"raw"`
}

var (
	planHeading = regexp.MustCompile(`^==> Would (?:upgrade|install) (\d+) `)
	planLine    = regexp.MustCompile(`^(\S+)\s+(?:(\S+)\s+-> )?(\S.*?)(?:\s+\((\d+(?:\.\d+)?[KMG]?B)\))?$`)
)

// parsePlanOutput reads the packages listed under brew's "Would upgrade" and
// "Would install" headings. It reports false unless every heading is followed
// by as many packages as it announces.
func parsePlanOutput(out string) ([]PlannedUpgrade, bool) {
	var found []PlannedUpgrade
	missing := 0
	for line := range strings.SplitSeq(out, "\n") {
		line = strings.TrimSpace(line)
		if m := planHeading.FindStringSubmatch(line); m != nil {
			if missing > 0 {
				return nil, false
			}
			missing, _ = strconv.Atoi(m[1])
			continue
		}
		if missing == 0 {
			continue
		}
		m := planLine.FindStringSubmatch(line)
		if m == nil || strings.HasPrefix(line, "==>") {
			return nil, false
		}
		found = append(found, PlannedUpgrade{Name: m[1], From: m[2], To: m[3], Size: m[4]})
		missing--
	}
	return found, missing == 0 && len(found) > 0
}

// buildUpgradePlan puts the output of each dry run together, separating the
// outdated packages that were asked for from the ones that come along.
func buildUpgradePlan(outputs []string, outdated []OutdatedPackage, snoozed func(name string, isCask bool) bool) UpgradePlan {
	asked := map[string]bool{}
	snoozedNames := map[string]bool{}
	for _, p := range outdated {
		if snoozed(p.Name, p.IsCask) {
			snoozedNames[p.Name] = true
		} else {
			asked[p.Name] = true
		}
	}
	plan := UpgradePlan{Packages: []PlannedUpgrade{}, Needed: []PlannedUpgrade{}}
	seen := map[PlannedUpgrade]bool{}
	var bytes float64
	for _, out := range outputs {
		found, ok := parsePlanOutput(out)
		if !ok {
			return UpgradePlan{Packages: []PlannedUpgrade{}, Needed: []PlannedUpgrade{}, Raw: strings.TrimSpace(strings.Join(outputs, "\n"))}
		}
		for _, p := range found {
			if seen[p] {
				continue
			}
			seen[p] = true
			bytes += parseBrewSize(p.Size)
			// brew prints the full name of a package from a tap, and
			// `brew outdated` only the last part.
			short := p.Name[strings.LastIndex(p.Name, "/")+1:]
			if asked[p.Name] || asked[short] {
				plan.Packages = append(plan.Packages, p)
				continue
			}
			p.Snoozed = snoozedNames[p.Name] || snoozedNames[short]
			plan.Needed = append(plan.Needed, p)
		}
	}
	plan.Download = formatBrewSize(bytes)
	return plan
}

var brewSizeUnits = []string{"B", "KB", "MB", "GB"}

// parseBrewSize reads a size as brew prints it, such as "54.6KB".
func parseBrewSize(s string) float64 {
	number := strings.TrimRight(s, "KMGB")
	n, err := strconv.ParseFloat(number, 64)
	if err != nil {
		return 0
	}
	for _, unit := range brewSizeUnits {
		if s[len(number):] == unit {
			return n
		}
		n *= 1000
	}
	return 0
}

// formatBrewSize is the reverse of parseBrewSize, empty for nothing.
func formatBrewSize(bytes float64) string {
	if bytes == 0 {
		return ""
	}
	unit := 0
	for bytes >= 999.95 && unit < len(brewSizeUnits)-1 {
		bytes /= 1000
		unit++
	}
	return strings.TrimSuffix(fmt.Sprintf("%.1f", bytes), ".0") + brewSizeUnits[unit]
}

// PlanUpgrade asks brew what the given upgrade commands (see
// UpgradeAllCommands) would do. It installs nothing, though brew may download
// small manifest files to learn the sizes.
func PlanUpgrade(ctx context.Context, cmds [][]string, outdated []OutdatedPackage, snoozed func(name string, isCask bool) bool) (UpgradePlan, error) {
	outputs := make([]string, 0, len(cmds))
	for _, cmd := range cmds {
		out, err := RunBrew(ctx, append([]string{cmd[0], "--dry-run"}, cmd[1:]...)...)
		if err != nil {
			return UpgradePlan{}, err
		}
		outputs = append(outputs, out)
	}
	return buildUpgradePlan(outputs, outdated, snoozed), nil
}
