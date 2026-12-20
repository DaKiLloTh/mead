package brew

import (
	"context"
	"reflect"
	"strings"
	"testing"
)

func snoozing(names ...string) func(string, bool) bool {
	return func(name string, _ bool) bool {
		return strings.Contains(" "+strings.Join(names, " ")+" ", " "+name+" ")
	}
}

func TestBuildUpgradePlan(t *testing.T) {
	outdated := []OutdatedPackage{{Name: "node"}, {Name: "mead", IsCask: true}, {Name: "icu4c@78"}}
	formulae := `==> Downloading https://ghcr.io/v2/homebrew/core/node/manifests/24.2.0
==> Would install 1 dependency:
simdjson 4.2.0 (1.2MB)
==> Would upgrade 1 requested outdated package
node 24.1.0 -> 24.2.0 (19.5MB)
==> Would upgrade 2 dependents
icu4c@78   78.1 -> 78.2        (30MB)
some-head  HEAD -> latest HEAD
==> 1 Pinned formula
git 2.50 -> 2.51
`
	casks := "==> Would upgrade 1 requested outdated package\ndakilloth/mead/mead 2.1.0 -> 2.2.0\n"
	got := buildUpgradePlan([]string{formulae, casks}, outdated, snoozing("icu4c@78"))
	want := UpgradePlan{
		Packages: []PlannedUpgrade{
			{Name: "node", From: "24.1.0", To: "24.2.0", Size: "19.5MB"},
			{Name: "dakilloth/mead/mead", From: "2.1.0", To: "2.2.0"},
		},
		Needed: []PlannedUpgrade{
			{Name: "simdjson", To: "4.2.0", Size: "1.2MB"},
			{Name: "icu4c@78", From: "78.1", To: "78.2", Size: "30MB", Snoozed: true},
			{Name: "some-head", From: "HEAD", To: "latest HEAD"},
		},
		Download: "50.7MB",
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v\nwant %+v", got, want)
	}
}

func TestBuildUpgradePlanListsAPackageOnce(t *testing.T) {
	out := "==> Would upgrade 1 outdated package\nnode 1 -> 2 (1MB)\n"
	got := buildUpgradePlan([]string{out, out}, []OutdatedPackage{{Name: "node"}}, snoozing())
	if len(got.Packages) != 1 || got.Download != "1MB" {
		t.Errorf("got %+v", got)
	}
}

func TestBuildUpgradePlanFallsBackToBrewsText(t *testing.T) {
	for name, out := range map[string]string{
		"no heading":       "Upgrading soon: node",
		"nothing":          "",
		"too few packages": "==> Would upgrade 2 outdated packages\nnode 1 -> 2",
		"cut short":        "==> Would upgrade 2 outdated packages\nnode 1 -> 2\n==> Would install 1 dependency:\na 1",
		"other heading":    "==> Would upgrade 2 outdated packages\nnode 1 -> 2\n==> Done",
		"unreadable line":  "==> Would upgrade 1 outdated package\nnode",
	} {
		got := buildUpgradePlan([]string{out}, nil, snoozing())
		if got.Raw != out || len(got.Packages)+len(got.Needed) != 0 {
			t.Errorf("%s: got %+v", name, got)
		}
	}
}

func TestBrewSizes(t *testing.T) {
	for size, bytes := range map[string]float64{"12B": 12, "54.6KB": 54600, "2MB": 2e6, "1.5GB": 1.5e9} {
		if got := parseBrewSize(size); got != bytes {
			t.Errorf("parseBrewSize(%q) = %v, want %v", size, got, bytes)
		}
		if got := formatBrewSize(bytes); got != size {
			t.Errorf("formatBrewSize(%v) = %q, want %q", bytes, got, size)
		}
	}
	for _, bad := range []string{"", "big", "3XB", "3"} {
		if got := parseBrewSize(bad); got != 0 {
			t.Errorf("parseBrewSize(%q) = %v", bad, got)
		}
	}
	if got := formatBrewSize(0); got != "" {
		t.Errorf("got %q for nothing", got)
	}
	if got := formatBrewSize(999_960); got != "1MB" {
		t.Errorf("got %q, want 1MB", got)
	}
}

func TestPlanUpgradeOnlyDoesDryRuns(t *testing.T) {
	fakeBrewScript(t, `[ "$1 $2" = "upgrade --dry-run" ] || exit 1
echo "==> Would upgrade 1 outdated package"
echo "$4 1 -> 2"
`)
	cmds := [][]string{{"upgrade", "--formula", "node"}, {"upgrade", "--cask", "mead"}}
	got, err := PlanUpgrade(context.Background(), cmds, []OutdatedPackage{{Name: "node"}, {Name: "mead", IsCask: true}}, snoozing())
	if err != nil || len(got.Packages) != 2 || got.Raw != "" {
		t.Errorf("got %+v, %v", got, err)
	}
}

func TestPlanUpgradeReportsBrewsError(t *testing.T) {
	fakeBrewScript(t, "echo 'Error: broken' >&2; exit 1\n")
	if _, err := PlanUpgrade(context.Background(), [][]string{{"upgrade"}}, nil, snoozing()); err == nil || !strings.Contains(err.Error(), "broken") {
		t.Errorf("got %v", err)
	}
}
