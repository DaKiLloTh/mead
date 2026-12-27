package menubar

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

const mead = "/Applications/mead.app/Contents/MacOS/mead"

// newTestAgent returns an Agent rooted in a temp dir, and the launchctl calls it
// makes.
func newTestAgent(t *testing.T) (*Agent, *[][]string) {
	t.Helper()
	dir := t.TempDir()
	calls := &[][]string{}
	return &Agent{
		launchAgentsDir: filepath.Join(dir, "LaunchAgents"),
		defaultMarker:   filepath.Join(dir, "config", "mead", "menubar-default-applied"),
		executable:      mead,
		uid:             501,
		launchctl: func(args ...string) error {
			*calls = append(*calls, args)
			return errors.New("not loaded")
		},
	}, calls
}

func write(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func start(t *testing.T, a *Agent) {
	t.Helper()
	if err := a.Start(); err != nil {
		t.Fatal(err)
	}
}

func TestPlistIsValidAndEscapesThePath(t *testing.T) {
	p := Plist("/Users/a&b/mead.app/Contents/MacOS/mead")
	for _, want := range []string{
		"<string>app.mead.login</string>",
		"<string>/Users/a&amp;b/mead.app/Contents/MacOS/mead</string>\n\t\t<string>--background</string>",
		"<key>RunAtLoad</key>\n\t<true/>",
	} {
		if !strings.Contains(string(p), want) {
			t.Errorf("plist missing %q:\n%s", want, p)
		}
	}
	if _, err := exec.LookPath("plutil"); err == nil {
		f := filepath.Join(t.TempDir(), "x.plist")
		write(t, f, string(p))
		if out, err := exec.Command("plutil", "-lint", f).CombinedOutput(); err != nil {
			t.Errorf("plutil -lint: %v: %s", err, out)
		}
	}
}

func TestFirstStartTurnsItOnThenRespectsOff(t *testing.T) {
	a, calls := newTestAgent(t)
	if got := a.Status(); got != (Status{Available: true}) {
		t.Errorf("before = %+v", got)
	}
	start(t, a)
	if !a.Status().Enabled {
		t.Fatal("not on after the first start")
	}
	for range 2 { // turning it off twice is fine
		if err := a.SetEnabled(false); err != nil {
			t.Fatal(err)
		}
	}
	start(t, a)
	if a.Status().Enabled {
		t.Error("turned back on after the user switched it off")
	}
	// launchd may have started mead, so stopping the agent would quit it.
	if len(*calls) != 0 {
		t.Errorf("launchctl calls = %v, want none", *calls)
	}
}

func TestStartReplacesARunningHelper(t *testing.T) {
	a, calls := newTestAgent(t)
	write(t, a.defaultMarker, "")
	write(t, a.plistPath(oldLabel), "old")
	start(t, a)
	if !a.Status().Enabled {
		t.Error("the built-in item is off though the helper was on")
	}
	if exists(a.plistPath(oldLabel)) {
		t.Error("the helper would still start at login")
	}
	if want := [][]string{{"bootout", "gui/501/app.mead.menubar"}}; !reflect.DeepEqual(*calls, want) {
		t.Errorf("launchctl calls = %v, want %v", *calls, want)
	}
	start(t, a)
	if len(*calls) != 1 {
		t.Errorf("stopped the helper again: %v", *calls)
	}
}

func TestStartKeepsItOffIfTheHelperWasOff(t *testing.T) {
	a, calls := newTestAgent(t)
	write(t, a.defaultMarker, "") // an older mead turned it on, then the user turned it off
	start(t, a)
	if a.Status().Enabled || len(*calls) != 0 {
		t.Errorf("status = %+v, calls = %v", a.Status(), *calls)
	}
}

func TestStartFollowsMeadWhenItMoves(t *testing.T) {
	a, _ := newTestAgent(t)
	start(t, a)
	a.executable = "/Users/me/Applications/mead.app/Contents/MacOS/mead"
	start(t, a)
	if got, _ := os.ReadFile(a.plistPath(Label)); string(got) != string(Plist(a.executable)) {
		t.Errorf("plist = %s", got)
	}
}

func TestABuildWithoutTheItemTouchesNothing(t *testing.T) {
	a, calls := newTestAgent(t)
	a.executable = ""
	write(t, a.plistPath(oldLabel), "old")
	start(t, a)
	if err := a.SetEnabled(true); err == nil {
		t.Error("SetEnabled worked")
	}
	if got := a.Status(); got != (Status{}) {
		t.Errorf("status = %+v", got)
	}
	if !exists(a.plistPath(oldLabel)) || exists(a.plistPath(Label)) || exists(a.defaultMarker) || len(*calls) != 0 {
		t.Error("changed something")
	}
}

func TestStartKeepsTheHelperIfItCantReplaceIt(t *testing.T) {
	a, calls := newTestAgent(t)
	write(t, a.defaultMarker, "")
	write(t, a.plistPath(oldLabel), "old")
	// A folder in the way, so the new plist can't be written.
	if err := os.MkdirAll(a.plistPath(Label), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := a.Start(); err == nil {
		t.Fatal("want an error")
	}
	if !exists(a.plistPath(oldLabel)) || len(*calls) != 0 {
		t.Error("removed the helper with nothing to replace it")
	}
}

func TestNewAgent(t *testing.T) {
	a, err := NewAgent(mead)
	if err != nil {
		t.Fatal(err)
	}
	if a.executable != mead || !strings.HasSuffix(a.launchAgentsDir, filepath.Join("Library", "LaunchAgents")) {
		t.Errorf("agent = %+v", a)
	}
}

func TestDryRunLeavesTheLoginItemAlone(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, calls := newTestAgent(t)
	if err := a.SetEnabled(true); err != nil {
		t.Fatal(err)
	}
	if a.Status().Enabled {
		t.Error("the login item was written in a dry run")
	}
	if len(*calls) != 0 {
		t.Errorf("launchctl calls = %v", *calls)
	}
}

// A dry run changes nothing on disk: no first-run marker, and the old helper's
// LaunchAgent stays.
func TestDryRunStartWritesAndRemovesNothing(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, calls := newTestAgent(t)
	write(t, a.plistPath(oldLabel), "old helper")
	start(t, a)
	if exists(a.defaultMarker) {
		t.Error("the first-run marker was written in a dry run")
	}
	if !exists(a.plistPath(oldLabel)) {
		t.Error("the old helper's plist was removed in a dry run")
	}
	if a.Status().Enabled || len(*calls) != 0 {
		t.Errorf("enabled=%v calls=%v", a.Status().Enabled, *calls)
	}
}
