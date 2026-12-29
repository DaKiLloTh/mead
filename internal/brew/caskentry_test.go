package brew

import (
	"os"
	"path/filepath"
	"testing"
)

// realAlfred lays out Caskroom/alfred as Homebrew did on a real Mac: a
// .metadata folder with the receipt, the config and a timestamped copy of the
// cask, and a version folder holding only a symlink to the app.
func (f *caskFixture) realAlfred() string {
	f.t.Helper()
	dir := filepath.Join(f.caskroom, "alfred")
	f.write(filepath.Join(dir, ".metadata", "INSTALL_RECEIPT.json"), `{"uninstall_artifacts":[{"app":["Alfred 5.app"]}]}`)
	f.write(filepath.Join(dir, ".metadata", "config.json"), `{"default":{},"explicit":{}}`)
	f.write(filepath.Join(dir, ".metadata", "5.8.1,2349", "20260926151007.314", "Casks", "alfred.json"), `{"token":"alfred"}`)
	if err := os.MkdirAll(filepath.Join(dir, "5.8.1,2349"), 0o755); err != nil {
		f.t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(f.apps, "Alfred 5.app"), filepath.Join(dir, "5.8.1,2349", "Alfred 5.app")); err != nil {
		f.t.Fatal(err)
	}
	return dir
}

func TestCaskEntryBlockerAllowsOnlyMetadataAndSymlinks(t *testing.T) {
	f := newCaskFixture(t)
	f.realAlfred()
	if b, err := CaskEntryBlocker(f.caskroom, "alfred"); err != nil || b != "" {
		t.Fatalf("the real alfred layout: %q, %v", b, err)
	}
	// What other casks leave in their version folder on a real Mac: a dmg's
	// hidden background image, a font's licence, an installer package.
	for name, rel := range map[string]string{
		"blender": filepath.Join("5.3.1", ".background.tif"),
		"font":    filepath.Join("3.5.1", "LICENSE"),
		"pkgcask": filepath.Join("1.0", "Setup.pkg"),
		"nested":  filepath.Join("1.0", "bin", "tool"),
		"loose":   "notes.txt",
	} {
		f.write(filepath.Join(f.caskroom, name, ".metadata", "INSTALL_RECEIPT.json"), `{}`)
		f.write(filepath.Join(f.caskroom, name, rel), "real")
		b, err := CaskEntryBlocker(f.caskroom, name)
		if err != nil || b != rel {
			t.Errorf("%s: blocker %q, %v, want %q", name, b, err, rel)
		}
	}
}

func TestCaskEntryBlockerNeverFollowsASymlink(t *testing.T) {
	f := newCaskFixture(t)
	f.realAlfred()
	// A link to a folder full of real files is still only a link.
	outside := filepath.Join(f.root, "outside")
	f.write(filepath.Join(outside, "precious.txt"), "keep")
	if err := os.Symlink(outside, filepath.Join(f.caskroom, "alfred", "5.8.1,2349", "Data")); err != nil {
		t.Fatal(err)
	}
	if b, err := CaskEntryBlocker(f.caskroom, "alfred"); err != nil || b != "" {
		t.Errorf("a symlink to a folder blocked: %q, %v", b, err)
	}
	// A cask folder that is itself a link is never removed.
	if err := os.Symlink(outside, filepath.Join(f.caskroom, "linked")); err != nil {
		t.Fatal(err)
	}
	if b, _ := CaskEntryBlocker(f.caskroom, "linked"); b == "" {
		t.Error("a symlinked cask folder was allowed")
	}
	if err := RemoveCaskEntry(f.caskroom, "linked"); err == nil {
		t.Error("removed through a symlinked cask folder")
	}
	if _, err := os.Stat(filepath.Join(outside, "precious.txt")); err != nil {
		t.Errorf("a file outside the Caskroom was touched: %v", err)
	}
	if _, err := CaskEntryBlocker(f.caskroom, "missing"); err == nil {
		t.Error("no error for a cask with no folder")
	}
	if _, err := CaskEntryBlocker(f.caskroom, "../x"); err == nil {
		t.Error("a name with .. was accepted")
	}
}

func TestRemoveCaskEntryLeavesTheAppAndWhatLinksPointAt(t *testing.T) {
	f := newCaskFixture(t)
	dir := f.realAlfred()
	app := filepath.Join(f.apps, "Alfred 5.app")
	f.write(filepath.Join(app, "Contents", "Info.plist"), "plist")
	f.write(filepath.Join(f.caskroom, "keep", ".metadata", "x"), "x")
	if err := RemoveCaskEntry(f.caskroom, "alfred"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(dir); !os.IsNotExist(err) {
		t.Errorf("the entry is still there: %v", err)
	}
	if _, err := os.Stat(filepath.Join(app, "Contents", "Info.plist")); err != nil {
		t.Errorf("the app was touched: %v", err)
	}
	if _, err := os.Stat(filepath.Join(f.caskroom, "keep", ".metadata", "x")); err != nil {
		t.Errorf("another cask was touched: %v", err)
	}
}

func TestRemoveCaskEntryRefusesARealFile(t *testing.T) {
	f := newCaskFixture(t)
	f.write(filepath.Join(f.caskroom, "blender", ".metadata", "INSTALL_RECEIPT.json"), `{}`)
	f.write(filepath.Join(f.caskroom, "blender", "5.3.1", ".background.tif"), "image")
	if err := RemoveCaskEntry(f.caskroom, "blender"); err == nil {
		t.Fatal("removed a folder that holds a real file")
	}
	if _, err := os.Stat(filepath.Join(f.caskroom, "blender", "5.3.1", ".background.tif")); err != nil {
		t.Errorf("the file went: %v", err)
	}
}

func TestCheckCaskroomRenamedSaysIfTheEntryCanGoAndTheCaskVersion(t *testing.T) {
	f := newCaskFixture(t)
	quit := `{"uninstall":[{"quit":["com.example.Alfred"]}]},`
	f.app("alfred", "5.8.1", "Alfred 5.app", false, quit)
	f.app("other", "1.0", "Other 1.app", false, `{"uninstall":[{"quit":["com.example.Other"]}]},`)
	for _, n := range []string{"Alfred 6.app", "Other 2.app"} {
		if err := os.MkdirAll(filepath.Join(f.apps, n), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// A real file in one of them.
	f.write(filepath.Join(f.caskroom, "other", "1.0", "Setup.pkg"), "pkg")
	ids := map[string]string{"Alfred 6.app": "com.example.Alfred", "Other 2.app": "com.example.Other"}
	vers := map[string]string{"Alfred 6.app": "6.0.3", "Other 2.app": "2.0"}
	casks := map[string]string{"alfred": "6.0.3,2410", "other": "1.5"}
	got := f.check(func(o *CaskCheckOptions) {
		o.ReadBundleID = func(p string) string { return ids[filepath.Base(p)] }
		o.ReadVersion = func(p string) string { return vers[filepath.Base(p)] }
		o.ReadCaskVersion = func(n string) string { return casks[n] }
	})
	by := map[string]CaskIssue{}
	for _, i := range got.Issues {
		by[i.Name] = i
	}
	a, o := by["alfred"], by["other"]
	if a.Kind != CaskRenamed || !a.CanRemoveEntry || a.EntryBlocker != "" || a.CaskVersion != "6.0.3,2410" || !a.CaskMatches {
		t.Errorf("alfred = %+v", a)
	}
	if o.Kind != CaskRenamed || o.CanRemoveEntry || o.EntryBlocker != filepath.Join("1.0", "Setup.pkg") || o.CaskMatches || o.CaskVersion != "1.5" {
		t.Errorf("other = %+v", o)
	}
	// Without a way to read the cask, nothing is claimed about its version.
	got = f.check(func(o *CaskCheckOptions) {
		o.ReadBundleID = func(p string) string { return ids[filepath.Base(p)] }
	})
	for _, i := range got.Issues {
		if i.CaskMatches || i.CaskVersion != "" {
			t.Errorf("%s claims a cask version: %+v", i.Name, i)
		}
	}
}
