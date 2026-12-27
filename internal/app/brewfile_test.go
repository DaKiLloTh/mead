package app

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"mead/internal/brew"
	"mead/internal/store"
)

func read(t *testing.T, p string) string {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestBrewfilePathSavedOrDefault(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("HOMEBREW_BUNDLE_FILE", "")
	t.Setenv("HOMEBREW_BUNDLE_FILE_GLOBAL", "")
	t.Setenv("XDG_CONFIG_HOME", "")
	a := &App{store: store.NewInMemory()}
	if got := a.brewfilePath(); got != filepath.Join(home, ".Brewfile") {
		t.Errorf("default = %s", got)
	}
	if err := a.SetBrewfilePath("  /x/Brewfile "); err != nil {
		t.Fatal(err)
	}
	if got := a.brewfilePath(); got != "/x/Brewfile" {
		t.Errorf("saved = %s", got)
	}
	_ = a.SetBrewfilePath("")
	if got := a.brewfilePath(); got != filepath.Join(home, ".Brewfile") {
		t.Errorf("reset = %s", got)
	}
}

// Adding creates the file, keeps comments and order, and adds the tap too.
func TestAddAndRemoveThroughApp(t *testing.T) {
	file := filepath.Join(t.TempDir(), "sub", "Brewfile")
	a := &App{store: store.NewInMemory()}
	_ = a.SetBrewfilePath(file)
	if err := a.AddToBrewfile("wget", "homebrew/core", false); err != nil {
		t.Fatal(err)
	}
	if got := read(t, file); got != "brew \"wget\"\n" {
		t.Fatalf("created file = %q", got)
	}
	if err := os.WriteFile(file, []byte("# mine\nbrew \"wget\"\n# apps\ncask \"firefox\"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := a.AddToBrewfile("terraform", "hashicorp/tap", false); err != nil {
		t.Fatal(err)
	}
	want := "# mine\nbrew \"wget\"\nbrew \"hashicorp/tap/terraform\"\n# apps\ncask \"firefox\"\n"
	got := read(t, file)
	if !strings.Contains(got, "# mine\n") || !strings.Contains(got, `tap "hashicorp/tap"`) || !strings.Contains(got, `brew "hashicorp/tap/terraform"`) {
		t.Fatalf("got %q, want something like %q", got, want)
	}
	if err := a.AddToBrewfile("terraform", "hashicorp/tap", false); err != nil {
		t.Fatal(err)
	}
	if read(t, file) != got {
		t.Error("adding twice changed the file")
	}
	entries, err := a.BrewfileEntries()
	if err != nil || len(entries) != 4 {
		t.Fatalf("entries = %+v %v", entries, err)
	}
	if err := a.RemoveFromBrewfile("firefox", true); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(read(t, file), "firefox") {
		t.Error("firefox not removed")
	}
	if err := a.RemoveFromBrewfile("firefox", true); err == nil {
		t.Error("removing a missing entry should say so")
	}
	if err := a.RemoveEntryFromBrewfile("tap", "hashicorp/tap"); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(read(t, file), "tap \"") {
		t.Error("tap not removed")
	}
}

func TestDiffBrewfileAtMissingFile(t *testing.T) {
	d, err := diffBrewfileAt(filepath.Join(t.TempDir(), "none"), []brew.BrewPackage{{Name: "wget", InstalledOnRequest: true}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if d.Exists || len(d.NotInFile) != 1 || len(d.NotInstalled) != 0 {
		t.Errorf("diff = %+v", d)
	}
}

func TestDiffBrewfileAt(t *testing.T) {
	file := filepath.Join(t.TempDir(), "Brewfile")
	_ = os.WriteFile(file, []byte("brew \"wget\"\nbrew \"jq\"\n"), 0o644)
	d, err := diffBrewfileAt(file, []brew.BrewPackage{{Name: "wget", InstalledOnRequest: true}, {Name: "bat", InstalledOnRequest: true}}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !d.Exists || d.InSync != 1 || len(d.NotInstalled) != 1 || d.NotInstalled[0].Name != "jq" || len(d.NotInFile) != 1 || d.NotInFile[0].Name != "bat" {
		t.Errorf("diff = %+v", d)
	}
}

func TestReadBrewfileUnreadable(t *testing.T) {
	if _, err := readBrewfile(t.TempDir()); err == nil {
		t.Error("a folder isn't a Brewfile")
	}
}

func TestHelpMentionsBrewfile(t *testing.T) {
	if !helpMentionsBrewfile("  --brewfile   Check formulae") || helpMentionsBrewfile("  --deps") {
		t.Error("wrong")
	}
}

func TestBrewfileVulnsArgs(t *testing.T) {
	got := brew.BrewfileVulnsArgs("/h/.Brewfile")
	if len(got) != 2 || got[0] != "vulns" || got[1] != "--brewfile=/h/.Brewfile" {
		t.Errorf("got %v", got)
	}
}

// The Brewfile is Ruby, so the name and tap are checked before anything is written.
func TestAddToBrewfileRefusesBadNamesThroughApp(t *testing.T) {
	file := filepath.Join(t.TempDir(), "Brewfile")
	a := &App{store: store.NewInMemory()}
	_ = a.SetBrewfilePath(file)
	for _, tc := range []struct{ name, tap string }{
		{"x#{`touch /tmp/pwned`}", ""},
		{"wget", "a/b#{1}"},
		{"wget", "../x"},
		{"a/b", ""},
		{"wget", "justone"},
		{"", ""},
		{"a$b", ""},
		{"a\\b", ""},
	} {
		if err := a.AddToBrewfile(tc.name, tc.tap, false); err == nil {
			t.Errorf("accepted name %q tap %q", tc.name, tc.tap)
		}
	}
	if _, err := os.Stat(file); err == nil {
		t.Error("a Brewfile was written")
	}
}

// Edits that overlap each keep their change: the read, edit and write of the
// file are one step.
func TestBrewfileEditsDoNotLoseEachOther(t *testing.T) {
	file := filepath.Join(t.TempDir(), "Brewfile")
	a := &App{store: store.NewInMemory()}
	_ = a.SetBrewfilePath(file)
	names := []string{"a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"}
	var wg sync.WaitGroup
	for _, n := range names {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := a.AddToBrewfile(n, "homebrew/core", false); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	got := read(t, file)
	for _, n := range names {
		if !strings.Contains(got, "brew \""+n+"\"\n") {
			t.Errorf("%s was lost:\n%s", n, got)
		}
	}
	for _, n := range names[:6] {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := a.RemoveFromBrewfile(n, false); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	got = read(t, file)
	for i, n := range names {
		if has := strings.Contains(got, "brew \""+n+"\"\n"); has != (i >= 6) {
			t.Errorf("%s listed = %v:\n%s", n, has, got)
		}
	}
}

func TestBrewfileEditKeepsLineEndingsThroughApp(t *testing.T) {
	file := filepath.Join(t.TempDir(), "Brewfile")
	if err := os.WriteFile(file, []byte("brew \"a\"\r\nbrew \"b\"\r\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	a := &App{store: store.NewInMemory()}
	_ = a.SetBrewfilePath(file)
	if err := a.AddToBrewfile("c", "homebrew/core", false); err != nil {
		t.Fatal(err)
	}
	if got := read(t, file); got != "brew \"a\"\r\nbrew \"b\"\r\nbrew \"c\"\r\n" {
		t.Errorf("got %q", got)
	}
}

func TestBrewfileEditLeavesAnUnreadableFileAlone(t *testing.T) {
	file := filepath.Join(t.TempDir(), "Brewfile")
	text := "brew \"foo\", args: {\n  HEAD: true\nbrew \"bar\"\n"
	if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	a := &App{store: store.NewInMemory()}
	_ = a.SetBrewfilePath(file)
	if err := a.RemoveFromBrewfile("bar", false); err == nil {
		t.Error("remove should refuse")
	}
	if err := a.AddToBrewfile("baz", "homebrew/core", false); err == nil {
		t.Error("add should refuse")
	}
	if err := a.RemoveEntryFromBrewfile("brew", "bar"); err == nil {
		t.Error("remove entry should refuse")
	}
	if got := read(t, file); got != text {
		t.Errorf("file changed: %q", got)
	}
}

// A tap's package and a core one with the same short name are different.
func TestRemoveTapPackageKeepsCoreOne(t *testing.T) {
	file := filepath.Join(t.TempDir(), "Brewfile")
	if err := os.WriteFile(file, []byte("tap \"a/b\"\nbrew \"a/b/node\"\nbrew \"node\"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	a := &App{store: store.NewInMemory()}
	_ = a.SetBrewfilePath(file)
	if err := a.RemoveFromBrewfile("a/b/node", false); err != nil {
		t.Fatal(err)
	}
	if got := read(t, file); got != "tap \"a/b\"\nbrew \"node\"\n" {
		t.Errorf("got %q", got)
	}
}
