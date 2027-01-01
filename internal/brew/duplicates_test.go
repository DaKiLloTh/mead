package brew

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func pkg(name string, isCask bool, mod func(*BrewPackage)) BrewPackage {
	p := BrewPackage{Name: name, FullName: name, IsCask: isCask, Tap: "homebrew/core", Installed: true, InstalledVersion: "1.0", Dependencies: []string{}}
	if isCask {
		p.Tap = "homebrew/cask"
	}
	if mod != nil {
		mod(&p)
	}
	return p
}

func sizes(m map[string]int64) func(string) int64 {
	return func(path string) int64 {
		for k, v := range m {
			if strings.HasSuffix(path, k) {
				return v
			}
		}
		return 0
	}
}

func groupByID(groups []DuplicateGroup, id string) *DuplicateGroup {
	for i := range groups {
		if groups[i].ID == id {
			return &groups[i]
		}
	}
	return nil
}

func TestNothingInstalledTwiceIsAnEmptyList(t *testing.T) {
	got := BuildDuplicates(DuplicateInput{Installed: []BrewPackage{pkg("git", false, nil), pkg("firefox", true, nil)}})
	if got == nil || len(got) != 0 {
		t.Errorf("got %#v, want an empty list", got)
	}
}

func TestSameNameFromTwoTaps(t *testing.T) {
	in := DuplicateInput{
		Installed: []BrewPackage{
			pkg("python", false, nil),
			pkg("python", false, func(p *BrewPackage) { p.Tap = "acme/tools"; p.FullName = "acme/tools/python" }),
			pkg("git", false, nil),
		},
		Cellar: "/cellar",
		Size:   sizes(map[string]int64{"/cellar/python": 3 << 20}),
	}
	g := groupByID(BuildDuplicates(in), "two-taps:formula:python")
	if g == nil || g.Kind != DupTwoTaps || len(g.Items) != 2 || !g.Judged {
		t.Fatalf("group = %+v", g)
	}
	if g.Items[1].FullName != "acme/tools/python" || g.Items[0].Size != "3.0 MiB" || g.SizeBytes != 6<<20 {
		t.Errorf("items = %+v size %d", g.Items, g.SizeBytes)
	}
}

func TestFormulaAndCaskWithTheSameNameOrCommand(t *testing.T) {
	in := DuplicateInput{
		Installed: []BrewPackage{
			pkg("docker", false, nil),
			pkg("docker", true, nil),
			pkg("awscli", false, nil),
			pkg("aws-vault", true, func(p *BrewPackage) { p.Artifacts = []string{"App: X.app", "Binary: $APPDIR/X.app/Contents/bin/aws"} }),
			pkg("unrelated", true, func(p *BrewPackage) { p.Artifacts = []string{"Binary: foo"} }),
		},
		Commands: map[string][]string{"awscli": {"aws", "aws_completer"}, "docker": {"docker"}},
	}
	groups := BuildDuplicates(in)
	same := groupByID(groups, "formula-and-cask:docker")
	if same == nil || len(same.Items) != 2 || same.Items[0].Kind != "formula" || same.Items[1].Kind != "cask" || len(same.Commands) != 0 {
		t.Fatalf("same name = %+v", same)
	}
	cmd := groupByID(groups, "formula-and-cask:awscli")
	if cmd == nil || !slices.Equal(cmd.Commands, []string{"aws"}) || cmd.Items[1].Name != "aws-vault" {
		t.Fatalf("same command = %+v", cmd)
	}
	for _, g := range groups {
		for _, it := range g.Items {
			if it.Name == "unrelated" {
				t.Errorf("unrelated cask grouped: %+v", g)
			}
		}
	}
}

func TestVersionedFormulaeBothLinked(t *testing.T) {
	linked := func(p *BrewPackage) { p.Linked = true }
	in := DuplicateInput{Installed: []BrewPackage{
		pkg("node", false, linked), pkg("node@22", false, linked), pkg("python@3.12", false, linked),
		pkg("python@3.11", false, nil), pkg("ruby", false, linked), pkg("ruby@3.3", false, nil),
	}}
	groups := BuildDuplicates(in)
	if len(groups) != 1 || groups[0].ID != "versioned-linked:node" || len(groups[0].Items) != 2 {
		t.Fatalf("groups = %+v", groups)
	}
}

func TestACopyAnotherPackageNeedsCannotBeRemoved(t *testing.T) {
	in := DuplicateInput{Installed: []BrewPackage{
		pkg("python", false, nil),
		pkg("python", false, func(p *BrewPackage) { p.Tap = "acme/tools"; p.FullName = "acme/tools/python" }),
		pkg("ansible", false, func(p *BrewPackage) { p.Dependencies = []string{"python"} }),
	}}
	g := groupByID(BuildDuplicates(in), "two-taps:formula:python")
	if g == nil || g.Judged || g.Items[0].Removable || !slices.Equal(g.Items[0].NeededBy, []string{"ansible"}) {
		t.Fatalf("group = %+v", g)
	}
}

func TestCanKeepNeedsEveryOtherCopyToBeRemovable(t *testing.T) {
	items := []DuplicateItem{{Removable: false}, {Removable: true}}
	if !CanKeep(items, 0) || CanKeep(items, 1) {
		t.Errorf("CanKeep wrong")
	}
}

// A cask's Caskroom folder links to the app it moved to /Applications. A second
// copy in ~/Applications is the duplicate, not the linked one.
func TestManualCopyNextToACasksApp(t *testing.T) {
	root := t.TempDir()
	apps, userApps, caskroom := filepath.Join(root, "Applications"), filepath.Join(root, "home", "Applications"), filepath.Join(root, "Caskroom")
	for _, d := range []string{filepath.Join(apps, "Firefox.app", "Contents"), filepath.Join(userApps, "Firefox.app", "Contents"), filepath.Join(caskroom, "firefox", "130.0"), filepath.Join(apps, "Other.app")} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(filepath.Join(apps, "Firefox.app"), filepath.Join(caskroom, "firefox", "130.0", "Firefox.app")); err != nil {
		t.Fatal(err)
	}
	in := DuplicateInput{
		Installed:  []BrewPackage{pkg("firefox", true, func(p *BrewPackage) { p.AppPaths = []string{"/Applications/Firefox.app"} })},
		AppDirs:    []string{apps, userApps},
		Caskroom:   caskroom,
		Size:       sizes(map[string]int64{"home/Applications/Firefox.app": 200 << 20, "Applications/Firefox.app": 210 << 20}),
		IsAppStore: func(path string) bool { return strings.Contains(path, "home") },
	}
	groups := BuildDuplicates(in)
	if len(groups) != 1 {
		t.Fatalf("groups = %+v", groups)
	}
	g := groups[0]
	if g.Kind != DupManualCopy || g.Name != "Firefox" || len(g.Items) != 2 || !g.Judged {
		t.Fatalf("group = %+v", g)
	}
	own, copy := g.Items[0], g.Items[1]
	resolved, _ := filepath.EvalSymlinks(filepath.Join(apps, "Firefox.app"))
	if own.Kind != "cask" || own.Path != resolved || copy.Kind != "app" || copy.Path != filepath.Join(userApps, "Firefox.app") || !copy.AppStore {
		t.Errorf("own = %+v copy = %+v", own, copy)
	}
	// The size is of the folder as the platform measures it, so only its unit and a floor are fixed.
	if !strings.HasSuffix(copy.Size, " MiB") || copy.SizeBytes < 200<<20 {
		t.Errorf("size = %q", copy.Size)
	}
}

func TestACaskWithOnlyItsOwnAppIsNotADuplicate(t *testing.T) {
	root := t.TempDir()
	apps, caskroom := filepath.Join(root, "Applications"), filepath.Join(root, "Caskroom")
	_ = os.MkdirAll(filepath.Join(apps, "Firefox.app"), 0o755)
	_ = os.MkdirAll(filepath.Join(caskroom, "firefox", "130.0"), 0o755)
	_ = os.Symlink(filepath.Join(apps, "Firefox.app"), filepath.Join(caskroom, "firefox", "130.0", "Firefox.app"))
	in := DuplicateInput{
		Installed: []BrewPackage{pkg("firefox", true, func(p *BrewPackage) { p.AppPaths = []string{"/Applications/Firefox.app"} })},
		AppDirs:   []string{apps, apps}, Caskroom: caskroom,
	}
	if got := BuildDuplicates(in); len(got) != 0 {
		t.Errorf("got %+v", got)
	}
	// And a cask with no Caskroom record can't be judged, so nothing is claimed.
	in.Caskroom = filepath.Join(root, "none")
	if got := BuildDuplicates(in); len(got) != 0 {
		t.Errorf("got %+v", got)
	}
}

func TestFormulaCommandsReadsTheLines(t *testing.T) {
	list := "awscli:aws aws_completer\ngit(2.4):git\nother:x\nnot a line\n"
	got := formulaCommands(list, map[string]bool{"awscli": true, "git": true})
	if !slices.Equal(got["awscli"], []string{"aws", "aws_completer"}) || !slices.Equal(got["git"], []string{"git"}) || len(got) != 2 {
		t.Errorf("got %v", got)
	}
}

func TestLargestGroupFirst(t *testing.T) {
	in := DuplicateInput{
		Installed: []BrewPackage{
			pkg("a", false, nil), pkg("a", false, func(p *BrewPackage) { p.Tap = "x/y" }),
			pkg("b", false, nil), pkg("b", false, func(p *BrewPackage) { p.Tap = "x/y" }),
		},
		Cellar: "/c", Size: sizes(map[string]int64{"/c/b": 100, "/c/a": 5}),
	}
	got := BuildDuplicates(in)
	if len(got) != 2 || got[0].Name != "b" {
		t.Errorf("got %+v", got)
	}
}

func TestFindDuplicatesReadsFromBrew(t *testing.T) {
	prefix := t.TempDir()
	fakeBrewScript(t, `case "$*" in
"info --json=v2 --installed") echo '{"formulae":[{"name":"docker","full_name":"docker","tap":"homebrew/core","installed":[{"version":"27"}],"dependencies":[]}],"casks":[{"token":"docker","full_token":"docker","tap":"homebrew/cask","installed":"4.0","artifacts":[]}]}';;
"--prefix") echo '`+prefix+`';;
"--cache") echo '`+prefix+`/cache';;
*) echo "unexpected: $*" >&2; exit 1;;
esac`)
	groups, err := FindDuplicates(context.Background(), nil, nil)
	if err != nil || len(groups) != 1 || groups[0].ID != "formula-and-cask:docker" {
		t.Fatalf("groups = %+v, err %v", groups, err)
	}
}

func TestQuitBundleIDsFromTheUninstallStanza(t *testing.T) {
	artifacts := []any{
		map[string]any{"app": []any{"Firefox.app"}},
		map[string]any{"uninstall": []any{
			map[string]any{"quit": "org.mozilla.firefox"},
			map[string]any{"quit": []any{"org.mozilla.firefox", "org.mozilla.updater"}, "delete": "/x"},
			"not a map",
		}},
		map[string]any{"uninstall": "not a list"},
	}
	got := parseQuitBundleIDs(artifacts)
	if !slices.Equal(got, []string{"org.mozilla.firefox", "org.mozilla.updater"}) {
		t.Errorf("got %v", got)
	}
	if parseQuitBundleIDs(nil) != nil {
		t.Error("want nil for no stanza")
	}
}

func TestCaskInfosAsksBrewOnceAndLeavesOutNonCasks(t *testing.T) {
	fakeBrewScript(t, `[ "$*" = "info --json=v2 --cask firefox zoom" ] || { echo "wrong args: $*" >&2; exit 1; }
echo '{"casks":[{"token":"firefox","full_token":"firefox","artifacts":[{"app":["Firefox.app"]},{"uninstall":[{"quit":"org.mozilla.firefox"}]}]}]}'`)
	got, err := CaskInfos(context.Background(), []string{"firefox", "zoom"})
	if err != nil || len(got) != 1 || got[0].Name != "firefox" || !slices.Equal(got[0].QuitBundleIDs, []string{"org.mozilla.firefox"}) {
		t.Fatalf("got %+v, err %v", got, err)
	}
	if got, err := CaskInfos(context.Background(), nil); err != nil || got != nil {
		t.Errorf("no names: %v, %v", got, err)
	}
	if _, err := CaskInfos(context.Background(), []string{"--evil"}); err == nil {
		t.Error("a name that looks like a flag must be refused")
	}
}
