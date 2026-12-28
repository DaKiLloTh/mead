package brew

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

// caskFixture builds a fake Caskroom and app folder in a temp dir.
type caskFixture struct {
	t        *testing.T
	root     string
	caskroom string
	apps     string
	receipts string
}

func newCaskFixture(t *testing.T) *caskFixture {
	t.Helper()
	root := t.TempDir()
	f := &caskFixture{t: t, root: root, caskroom: filepath.Join(root, "Caskroom"), apps: filepath.Join(root, "Applications"), receipts: filepath.Join(root, "receipts")}
	for _, d := range []string{f.caskroom, f.apps, f.receipts} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return f
}

func (f *caskFixture) write(path, body string) {
	f.t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		f.t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		f.t.Fatal(err)
	}
}

// app installs a cask the way Homebrew does: the app in the app folder, a link
// to it in the version folder and a receipt.
func (f *caskFixture) app(name, version, appName string, present bool, receiptExtra string) {
	f.t.Helper()
	dir := filepath.Join(f.caskroom, name)
	if err := os.MkdirAll(filepath.Join(dir, version), 0o755); err != nil {
		f.t.Fatal(err)
	}
	target := filepath.Join(f.apps, appName)
	if present {
		if err := os.MkdirAll(target, 0o755); err != nil {
			f.t.Fatal(err)
		}
	}
	if err := os.Symlink(target, filepath.Join(dir, version, appName)); err != nil {
		f.t.Fatal(err)
	}
	f.write(filepath.Join(dir, ".metadata", "INSTALL_RECEIPT.json"),
		`{"source":{"version":"`+version+`","bundle_short_version":"`+version+`"},"uninstall_artifacts":[`+receiptExtra+`{"app":["`+appName+`"]}]}`)
}

func (f *caskFixture) check(mod func(*CaskCheckOptions)) CaskCheck {
	opt := CaskCheckOptions{AppDir: f.apps, ReceiptsDir: f.receipts, ReadVersion: func(string) string { return "" }}
	if mod != nil {
		mod(&opt)
	}
	return CheckCaskroom(f.caskroom, opt)
}

func kinds(c CaskCheck) map[string]string {
	m := map[string]string{}
	for _, i := range c.Issues {
		m[i.Name] = i.Kind
	}
	return m
}

func TestCheckCaskroomHealthyCaskHasNoIssue(t *testing.T) {
	f := newCaskFixture(t)
	f.app("firefox", "130.0", "Firefox.app", true, "")
	got := f.check(nil)
	if got.Checked != 1 || len(got.Issues) != 0 || got.Broken() != 0 {
		t.Errorf("got %+v", got)
	}
}

func TestCheckCaskroomFindsADeletedApp(t *testing.T) {
	f := newCaskFixture(t)
	f.app("firefox", "130.0", "Firefox.app", false, "")
	f.app("slack", "4.0", "Slack.app", true, "")
	got := f.check(nil)
	if !reflect.DeepEqual(kinds(got), map[string]string{"firefox": CaskMissingApp}) || got.Checked != 2 {
		t.Fatalf("got %+v", got)
	}
	i := got.Issues[0]
	if i.Version != "130.0" || i.Folder != f.apps || !reflect.DeepEqual(i.Missing, []string{filepath.Join(f.apps, "Firefox.app")}) {
		t.Errorf("issue = %+v", i)
	}
	if got.Broken() != 1 {
		t.Errorf("Broken = %d", got.Broken())
	}
}

func TestCheckCaskroomUsesTheReceiptsAppFolder(t *testing.T) {
	f := newCaskFixture(t)
	other := filepath.Join(f.root, "Other")
	f.app("tool", "1.0", "Tool.app", false, "")
	// The link is removed, so the receipt's folder is where it looks.
	_ = os.Remove(filepath.Join(f.caskroom, "tool", "1.0", "Tool.app"))
	f.write(filepath.Join(f.caskroom, "tool", "1.0", "keep"), "x")
	f.write(filepath.Join(f.caskroom, "tool", ".metadata", "config.json"), `{"default":{"appdir":"`+other+`"}}`)
	got := f.check(nil)
	if len(got.Issues) != 1 || got.Issues[0].Folder != other {
		t.Fatalf("got %+v", got)
	}
	if err := os.MkdirAll(filepath.Join(other, "Tool.app"), 0o755); err != nil {
		t.Fatal(err)
	}
	if got := f.check(nil); len(got.Issues) != 0 {
		t.Errorf("app is there now: %+v", got)
	}
}

func TestCheckCaskroomCasksWithoutAnAppAreSkipped(t *testing.T) {
	f := newCaskFixture(t)
	f.write(filepath.Join(f.caskroom, "font-fira", "1.0", "Fira.ttf"), "x")
	f.write(filepath.Join(f.caskroom, "font-fira", ".metadata", "INSTALL_RECEIPT.json"), `{"uninstall_artifacts":[{"font":["Fira.ttf"]}]}`)
	// An older cask with no receipt but files is fine too.
	f.write(filepath.Join(f.caskroom, "old", "2.0", "thing"), "x")
	if got := f.check(nil); len(got.Issues) != 0 || got.Checked != 2 {
		t.Errorf("got %+v", got)
	}
}

func TestCheckCaskroomIncompleteFolders(t *testing.T) {
	f := newCaskFixture(t)
	// Only metadata: the version folder is gone.
	f.write(filepath.Join(f.caskroom, "nover", ".metadata", "INSTALL_RECEIPT.json"), `{}`)
	// No receipt and nothing in the version folder.
	if err := os.MkdirAll(filepath.Join(f.caskroom, "empty", "1.0"), 0o755); err != nil {
		t.Fatal(err)
	}
	// An update made a new, empty folder next to the old one.
	f.app("half", "1.0", "Half.app", true, "")
	old := time.Now().Add(-time.Hour)
	if err := os.Chtimes(filepath.Join(f.caskroom, "half", "1.0"), old, old); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(f.caskroom, "half", "2.0"), 0o755); err != nil {
		t.Fatal(err)
	}
	got := f.check(nil)
	want := map[string]string{"nover": CaskIncomplete, "empty": CaskIncomplete, "half": CaskIncomplete}
	if !reflect.DeepEqual(kinds(got), want) {
		t.Errorf("kinds = %v", kinds(got))
	}
}

func TestCheckCaskroomIgnoresHiddenEntriesAndFiles(t *testing.T) {
	f := newCaskFixture(t)
	f.write(filepath.Join(f.caskroom, ".DS_Store"), "x")
	f.write(filepath.Join(f.caskroom, "stray-file"), "x")
	if got := f.check(nil); got.Checked != 0 || len(got.Issues) != 0 {
		t.Errorf("got %+v", got)
	}
	if got := CheckCaskroom(filepath.Join(f.root, "none"), CaskCheckOptions{}); got.Issues == nil || got.Checked != 0 {
		t.Errorf("missing Caskroom: %+v", got)
	}
}

func TestCheckCaskroomVersionOnDisk(t *testing.T) {
	f := newCaskFixture(t)
	f.app("exact", "1.2.3", "Exact.app", true, "")
	f.app("older", "2.0", "Older.app", true, "")
	f.app("selfupdating", "3.0", "Self.app", true, "")
	// No receipt version: the folder name is compared loosely.
	f.app("loose", "5.8.1,2349", "Loose.app", true, "")
	f.write(filepath.Join(f.caskroom, "loose", ".metadata", "INSTALL_RECEIPT.json"), `{"uninstall_artifacts":[{"app":["Loose.app"]}]}`)
	f.app("latest", "latest", "Latest.app", true, "")
	versions := map[string]string{"Exact.app": "1.2.3", "Older.app": "1.9", "Self.app": "9.9", "Loose.app": "5.8.1", "Latest.app": "7"}
	calls := 0
	got := f.check(func(o *CaskCheckOptions) {
		o.ReadVersion = func(p string) string { return versions[filepath.Base(p)] }
		o.SelfUpdates = func() map[string]bool { calls++; return map[string]bool{"selfupdating": true} }
	})
	if !reflect.DeepEqual(kinds(got), map[string]string{"older": CaskVersionDiffers}) {
		t.Fatalf("kinds = %v", kinds(got))
	}
	i := got.Issues[0]
	if i.OnDisk != "1.9" || i.Expected != "2.0" || calls != 1 {
		t.Errorf("issue = %+v, calls = %d", i, calls)
	}
	if got.Broken() != 0 {
		t.Errorf("a differing version isn't counted as broken")
	}
}

func TestCheckCaskroomPackageReceipts(t *testing.T) {
	f := newCaskFixture(t)
	pkg := func(name string, ids string) {
		f.write(filepath.Join(f.caskroom, name, "1.0", name+".pkg"), "x")
		f.write(filepath.Join(f.caskroom, name, ".metadata", "INSTALL_RECEIPT.json"),
			`{"uninstall_artifacts":[{"uninstall":[{"pkgutil":`+ids+`,"launchctl":"com.x.helper"}]},{"pkg":["`+name+`.pkg"]}]}`)
	}
	pkg("gone", `"com.gone.pkg"`)
	pkg("there", `["com.there.a","com.there.b"]`)
	pkg("globbed", `"com.glob.*"`)
	pkg("partly", `["com.there.a","com.nope"]`)
	f.write(filepath.Join(f.receipts, "com.there.a.plist"), "x")
	f.write(filepath.Join(f.receipts, "com.there.b.plist"), "x")
	got := f.check(nil)
	if !reflect.DeepEqual(kinds(got), map[string]string{"gone": CaskMissingPkg}) {
		t.Fatalf("kinds = %v", kinds(got))
	}
	i := got.Issues[0]
	if !reflect.DeepEqual(i.Missing, []string{"com.gone.pkg"}) || !reflect.DeepEqual(i.UninstallSteps, []string{"launchctl: com.x.helper", "pkgutil: com.gone.pkg"}) {
		t.Errorf("issue = %+v", i)
	}
}

func TestCheckCaskroomUninstallStepsAndSkipped(t *testing.T) {
	f := newCaskFixture(t)
	f.app("firefox", "130.0", "Firefox.app", false,
		`{"uninstall":[{"quit":["org.mozilla.firefox"],"script":{"executable":"rm.sh"},"delete":"/x"}]},`)
	got := f.check(func(o *CaskCheckOptions) { o.Skipped = map[string]bool{"firefox": true} })
	if len(got.Issues) != 1 || !got.Issues[0].Skipped || got.Broken() != 0 {
		t.Fatalf("got %+v", got)
	}
	want := []string{"delete: /x", "quit: org.mozilla.firefox", `script: {"executable":"rm.sh"}`}
	if !reflect.DeepEqual(got.Issues[0].UninstallSteps, want) {
		t.Errorf("steps = %q", got.Issues[0].UninstallSteps)
	}
}

func TestCheckCaskroomAppWithATargetName(t *testing.T) {
	f := newCaskFixture(t)
	f.app("renamed", "1.0", "Real.app", true, "")
	f.write(filepath.Join(f.caskroom, "renamed", ".metadata", "INSTALL_RECEIPT.json"), `{"uninstall_artifacts":[{"app":[{"target":"Real.app"}]}]}`)
	if got := f.check(nil); len(got.Issues) != 0 {
		t.Errorf("got %+v", got)
	}
	if err := os.RemoveAll(filepath.Join(f.apps, "Real.app")); err != nil {
		t.Fatal(err)
	}
	if got := f.check(nil); len(got.Issues) != 1 {
		t.Errorf("got %+v", got)
	}
}

func TestSameVersion(t *testing.T) {
	for _, c := range []struct {
		disk, want string
		strict, ok bool
	}{
		{"1.2.3", "1.2.3", true, true},
		{"v1.2.3", "1.2.3", true, true},
		{"1.2.3", "1.2.4", true, false},
		{"5.8.1", "5.8.1,2349", false, true},
		{"5.8.1", "5.8.2,2349", false, false},
		{"24.1", "24.1.0", false, true},
		{"1.0", "2.0", false, false},
	} {
		if got := sameVersion(c.disk, c.want, c.strict); got != c.ok {
			t.Errorf("sameVersion(%q, %q, %v) = %v", c.disk, c.want, c.strict, got)
		}
	}
}

func TestCheckCasksReadsTheCaskroomBrewNames(t *testing.T) {
	f := newCaskFixture(t)
	f.app("firefox", "130.0", "Firefox.app", false, "")
	f.app("selfupdating", "3.0", "Self.app", true, "")
	// Brew says where the prefix is, and which casks update themselves.
	fakeBrewScript(t, `case "$1" in
  --prefix) echo '`+f.root+`' ;;
  info) echo '{"formulae":[],"casks":[{"token":"selfupdating","full_token":"selfupdating","version":"3.0","auto_updates":true,"installed":"3.0","artifacts":[]}]}' ;;
esac
`)
	selfUpdatesSet = nil
	got, err := CheckCasks(context.Background(), f.apps, []string{"nothing"})
	if err != nil || got.Checked != 2 || len(kinds(got)) != 1 || kinds(got)["firefox"] != CaskMissingApp {
		t.Fatalf("got %+v, %v", got, err)
	}
	// Only a differing version needs the list of casks that update themselves.
	if selfUpdatesSet != nil {
		t.Error("asked brew for the self-updating casks without a version to explain")
	}
	if set := selfUpdatingCasks(context.Background()); !set["selfupdating"] {
		t.Errorf("self-updating casks = %v", set)
	}
	if again := selfUpdatingCasks(context.Background()); !again["selfupdating"] {
		t.Error("the answer wasn't kept")
	}
	selfUpdatesSet = nil
}

func TestCheckCasksFailsWithoutBrew(t *testing.T) {
	fakeBrewScript(t, "exit 1\n")
	if _, err := CheckCasks(context.Background(), "", nil); err == nil {
		t.Error("no error when brew can't say where it is")
	}
}

func TestCheckCaskroomAppThatUpdatedItselfToANewName(t *testing.T) {
	f := newCaskFixture(t)
	quit := `{"uninstall":[{"quit":["com.example.Alfred"]}]},`
	f.app("alfred", "5.8.1", "Alfred 5.app", false, quit)
	// The new app has the same bundle id under another name. Others don't match.
	for _, n := range []string{"Alfred 6.app", "Other.app"} {
		if err := os.MkdirAll(filepath.Join(f.apps, n), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	ids := map[string]string{"Alfred 6.app": "com.example.Alfred", "Other.app": "com.example.Other"}
	reads := 0
	opts := func(o *CaskCheckOptions) {
		o.ReadBundleID = func(p string) string { reads++; return ids[filepath.Base(p)] }
		o.ReadVersion = func(p string) string { return map[string]string{"Alfred 6.app": "6.0"}[filepath.Base(p)] }
	}
	got := f.check(opts)
	if !reflect.DeepEqual(kinds(got), map[string]string{"alfred": CaskRenamed}) {
		t.Fatalf("got %+v", got)
	}
	i := got.Issues[0]
	if i.RenamedTo != filepath.Join(f.apps, "Alfred 6.app") || i.OnDisk != "6.0" || got.Broken() != 0 {
		t.Errorf("issue = %+v, broken %d", i, got.Broken())
	}
	// Without a matching bundle id it is a deleted app.
	ids["Alfred 6.app"] = "com.example.Different"
	if got := f.check(opts); kinds(got)["alfred"] != CaskMissingApp || got.Broken() != 1 {
		t.Errorf("no match: %+v", got)
	}
}
