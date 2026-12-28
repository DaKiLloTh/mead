package snapshots

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"mead/internal/brew"
)

const dumpA = `tap "hashicorp/tap"
brew "git"
brew "hashicorp/tap/terraform"
cask "firefox"
mas "Xcode", id: 497799835
vscode "golang.go"
`

const dumpB = `tap "hashicorp/tap"
tap "homebrew/cask-fonts"
brew "git"
brew "jq"
cask "firefox"
cask "iterm2"
mas "Xcode", id: 497799835
`

func pk(name string, cask bool, version string) brew.BrewPackage {
	return brew.BrewPackage{Name: name, IsCask: cask, InstalledVersion: version, Installed: true}
}

var t0 = time.Date(2026, 12, 20, 9, 0, 0, 0, time.UTC)

func TestTakeListGetRoundTrip(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "snapshots")
	info, err := Take(dir, Input{Brewfile: dumpA, Pkgs: []brew.BrewPackage{pk("git", false, "2.50"), pk("firefox", true, "140"), pk("gone", false, "")}, Reason: ReasonManual, Now: t0}, 5)
	if err != nil {
		t.Fatal(err)
	}
	if info.ID != "20261220-090000" || !info.Change.First || info.Counts != (Counts{Formulae: 2, Casks: 1, Taps: 1, Mas: 1, Vscode: 1}) {
		t.Errorf("info = %+v", info)
	}
	if info.Summary() != "first snapshot" {
		t.Errorf("summary = %q", info.Summary())
	}
	got, err := Get(dir, info.ID)
	if err != nil || got.Brewfile != dumpA || len(got.Pkgs) != 3 {
		t.Fatalf("get = %+v, %v", got, err)
	}
	if st, _ := os.Stat(filepath.Join(dir, info.ID+".Brewfile")); st.Mode().Perm() != 0o600 {
		t.Errorf("mode = %v", st.Mode())
	}
	l := List(dir)
	if len(l) != 1 || l[0].ID != info.ID || l[0].Bytes == 0 {
		t.Errorf("list = %+v", l)
	}
}

func TestLabelIsWhatChangedSincePrevious(t *testing.T) {
	dir := t.TempDir()
	if _, err := Take(dir, Input{Brewfile: dumpA, Pkgs: []brew.BrewPackage{pk("git", false, "2.50")}, Now: t0}, 5); err != nil {
		t.Fatal(err)
	}
	b, err := Take(dir, Input{Brewfile: dumpB, Pkgs: []brew.BrewPackage{pk("git", false, "2.51")}, Reason: ReasonAuto, Now: t0.Add(time.Hour)}, 5)
	if err != nil {
		t.Fatal(err)
	}
	// Added: tap cask-fonts, jq, iterm2. Removed: terraform (the vscode entry is
	// not compared). Updated: git.
	if b.Change != (Change{Added: 3, Removed: 1, Updated: 1}) {
		t.Errorf("change = %+v", b.Change)
	}
	if !strings.Contains(b.Summary(), "3 added, 1 removed, 1 updated") {
		t.Errorf("summary = %q", b.Summary())
	}
	c, _ := Take(dir, Input{Brewfile: dumpB, Pkgs: []brew.BrewPackage{pk("git", false, "2.51")}, Now: t0.Add(2 * time.Hour)}, 5)
	if !c.Change.None() || !strings.Contains(c.Summary(), "nothing changed") {
		t.Errorf("none = %+v %q", c.Change, c.Summary())
	}
	l := List(dir)
	if len(l) != 3 || l[0].ID != c.ID || l[2].Change.First != true {
		t.Errorf("order = %+v", l)
	}
}

func TestSameSecondGetsOwnID(t *testing.T) {
	dir := t.TempDir()
	a, _ := Take(dir, Input{Brewfile: dumpA, Now: t0}, 5)
	b, err := Take(dir, Input{Brewfile: dumpB, Now: t0}, 5)
	if err != nil || a.ID == b.ID || !ValidID(b.ID) {
		t.Fatalf("ids = %q %q, %v", a.ID, b.ID, err)
	}
	if l := List(dir); len(l) != 2 || l[0].ID != b.ID {
		t.Errorf("list = %+v", l)
	}
}

func TestRetentionKeepsNewest(t *testing.T) {
	dir := t.TempDir()
	var ids []string
	for i := 0; i < 6; i++ {
		in, err := Take(dir, Input{Brewfile: dumpA, Now: t0.Add(time.Duration(i) * time.Hour)}, 3)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, in.ID)
	}
	l := List(dir)
	if len(l) != 3 || l[0].ID != ids[5] || l[2].ID != ids[3] {
		t.Fatalf("kept %+v", l)
	}
	for _, id := range ids[:3] {
		if exists(filepath.Join(dir, id+".Brewfile")) || exists(filepath.Join(dir, id+".json")) {
			t.Errorf("%s files left", id)
		}
	}
	// 0 means the default, and a huge number is capped.
	if n := Prune(dir, 0); n != 0 {
		t.Errorf("pruned %d", n)
	}
	if n := Prune(dir, 100000); n != 0 {
		t.Errorf("pruned %d", n)
	}
}

func TestRetentionSizeCapKeepsOneAndTheNewest(t *testing.T) {
	old := maxTotal
	t.Cleanup(func() { maxTotal = old })
	dir := t.TempDir()
	for i := 0; i < 4; i++ {
		if _, err := Take(dir, Input{Brewfile: dumpA, Now: t0.Add(time.Duration(i) * time.Hour)}, 10); err != nil {
			t.Fatal(err)
		}
	}
	maxTotal = 1
	if n := Prune(dir, 10); n != 3 {
		t.Errorf("pruned %d", n)
	}
	if l := List(dir); len(l) != 1 || l[0].Taken.Hour() != 12 {
		t.Errorf("left %+v", l)
	}
}

func TestTakeRefusesHugeAndBinary(t *testing.T) {
	dir := t.TempDir()
	if _, err := Take(dir, Input{Brewfile: strings.Repeat("x", maxBrewfile+1)}, 5); err == nil {
		t.Error("huge Brewfile was taken")
	}
	if _, err := Take(dir, Input{Brewfile: "brew \"a\"\x00"}, 5); err == nil {
		t.Error("binary Brewfile was taken")
	}
	if len(List(dir)) != 0 {
		t.Error("something was saved")
	}
}

func TestIDsCannotNamePaths(t *testing.T) {
	dir := t.TempDir()
	for _, id := range []string{"", "../x", "20261220-090000/../..", "a", "20261220-090000.json", "20261220-0900"} {
		if ValidID(id) {
			t.Errorf("%q is valid", id)
		}
		if _, err := Get(dir, id); err == nil {
			t.Errorf("Get(%q) worked", id)
		}
		if err := Delete(dir, id); err == nil {
			t.Errorf("Delete(%q) worked", id)
		}
	}
	if _, err := Get(dir, "20261220-090000"); err == nil {
		t.Error("missing snapshot was read")
	}
	if err := Delete(dir, "20261220-090000"); err == nil {
		t.Error("missing snapshot was deleted")
	}
}

func TestBrokenSnapshotsAreSkipped(t *testing.T) {
	dir := t.TempDir()
	good, _ := Take(dir, Input{Brewfile: dumpA, Now: t0}, 5)
	_ = os.WriteFile(filepath.Join(dir, "20261221-000000.json"), []byte("{nope"), 0o600)
	_ = os.WriteFile(filepath.Join(dir, "20261222-000000.json"), []byte("{}"), 0o600) // no Brewfile
	_ = os.WriteFile(filepath.Join(dir, "notes.json"), []byte("{}"), 0o600)
	if l := List(dir); len(l) != 1 || l[0].ID != good.ID {
		t.Errorf("list = %+v", l)
	}
	if Latest(t.TempDir()) != nil {
		t.Error("an empty folder has a latest")
	}
	if List(filepath.Join(dir, "nope")) == nil {
		t.Error("list is nil, not empty")
	}
}

func TestDeleteRemovesBothFiles(t *testing.T) {
	dir := t.TempDir()
	in, _ := Take(dir, Input{Brewfile: dumpA, Now: t0}, 5)
	if err := Delete(dir, in.ID); err != nil {
		t.Fatal(err)
	}
	if es, _ := os.ReadDir(dir); len(es) != 0 {
		t.Errorf("left %v", es)
	}
}

func TestDiffAcrossEveryKind(t *testing.T) {
	dir := t.TempDir()
	in, _ := Take(dir, Input{Brewfile: dumpA, Pkgs: []brew.BrewPackage{pk("git", false, "2.50"), pk("firefox", true, "140"), pk("terraform", false, "1.9"), pk("openssl@3", false, "3.5")}, Now: t0}, 5)
	snap, _ := Get(dir, in.ID)
	d := CompareNow(snap, dumpB, []brew.BrewPackage{pk("git", false, "2.51"), pk("firefox", true, "140"), pk("openssl@3", false, "3.6"), pk("jq", false, "1.7")})
	names := func(items []Item) string {
		var s []string
		for _, i := range items {
			s = append(s, i.Kind+":"+i.Name)
		}
		return strings.Join(s, " ")
	}
	if got := names(d.Added); got != "tap:homebrew/cask-fonts brew:jq cask:iterm2" {
		t.Errorf("added = %s", got)
	}
	if got := names(d.Removed); got != "brew:hashicorp/tap/terraform" {
		t.Errorf("removed = %s", got)
	}
	if len(d.Updated) != 2 || d.Updated[0] != (Update{Name: "git", From: "2.50", To: "2.51"}) || d.Updated[1].Name != "openssl@3" {
		t.Errorf("updated = %+v", d.Updated)
	}
	// terraform vanished from the installed list, so no version change is claimed for it.
	if d.Same != 4 {
		t.Errorf("same = %d", d.Same)
	}
	if d.Info.ID != in.ID {
		t.Errorf("info = %+v", d.Info)
	}
}

func TestDiffNamesIgnoreCaseAndOfficialTapPrefix(t *testing.T) {
	snap := &Snapshot{Brewfile: "brew \"homebrew/core/wget\"\ncask \"Firefox\"\n"}
	d := Compare(snap, "brew \"wget\"\ncask \"firefox\"\n", nil)
	if len(d.Added)+len(d.Removed) != 0 || d.Same != 2 {
		t.Errorf("diff = %+v", d)
	}
	// A formula and a cask with the same name stay apart.
	d = Compare(&Snapshot{Brewfile: "brew \"x\"\n"}, "cask \"x\"\n", nil)
	if len(d.Added) != 1 || len(d.Removed) != 1 {
		t.Errorf("diff = %+v", d)
	}
}

func TestDiffOfNothing(t *testing.T) {
	d := Compare(&Snapshot{}, "", nil)
	if d.Added == nil || d.Removed == nil || d.Updated == nil || d.Same != 0 {
		t.Errorf("diff = %+v", d)
	}
}

func TestCompareIgnoresOtherManagersInOlderSnapshots(t *testing.T) {
	snap := &Snapshot{Brewfile: "brew \"git\"\ncargo \"ripgrep\"\nvscode \"a.b\"\nnpm \"left-pad\"\n"}
	d := Compare(snap, "brew \"git\"\n", nil)
	if len(d.Removed) != 0 || len(d.Added) != 0 || d.Same != 1 {
		t.Errorf("diff = %+v", d)
	}
}
