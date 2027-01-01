package app

import (
	"context"
	"errors"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/runningapps"
	"mead/internal/store"
)

// openProcs is a process list a test changes as apps quit.
type openProcs struct {
	mu    sync.Mutex
	paths []string
}

func (o *openProcs) Executables(context.Context) ([]string, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	return slices.Clone(o.paths), nil
}

func (o *openProcs) close(app string) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.paths = slices.DeleteFunc(o.paths, func(p string) bool { return strings.HasPrefix(p, app+"/") })
}

// politeQuitter closes the apps it is asked about, except the ones in stays,
// which stand for an app showing a save dialog.
type politeQuitter struct {
	procs *openProcs
	stays map[string]bool
	mu    sync.Mutex
	asked []string
	err   error
}

func (q *politeQuitter) Quit(_ context.Context, a runningapps.App) error {
	q.mu.Lock()
	q.asked = append(q.asked, a.Name)
	q.mu.Unlock()
	if !q.stays[a.Name] {
		q.procs.close(a.Path)
	}
	return q.err
}

func runningApp(t *testing.T, procs ...string) (*App, *openProcs) {
	t.Helper()
	o := &openProcs{paths: procs}
	casks := map[string]brew.BrewPackage{
		"firefox": {Name: "firefox", FullName: "firefox", IsCask: true, AppPaths: []string{"/Applications/Firefox.app"}},
		"zoom":    {Name: "zoom", FullName: "zoom", IsCask: true, AppPaths: []string{"/Applications/zoom.us.app"}},
		"pkgonly": {Name: "pkgonly", FullName: "pkgonly", IsCask: true},
	}
	a := &App{store: store.NewInMemory()}
	a.running = runningState{
		procs: o,
		info: func(_ context.Context, names []string) ([]brew.BrewPackage, error) {
			var out []brew.BrewPackage
			for _, n := range names {
				if p, ok := casks[n]; ok {
					out = append(out, p)
				}
			}
			return out, nil
		},
		bundleID: func(context.Context, string) string { return "" },
		wait:     60 * time.Millisecond,
		poll:     10 * time.Millisecond,
	}
	return a, o
}

const (
	firefoxProc = "/Applications/Firefox.app/Contents/MacOS/firefox"
	zoomProc    = "/Applications/zoom.us.app/Contents/MacOS/zoom.us"
)

func TestRunningAppsListsOnlyTheOpenAppsOfTheCasks(t *testing.T) {
	a, _ := runningApp(t, firefoxProc, "/sbin/launchd")
	apps, err := a.RunningApps([]string{"firefox", "zoom", "pkgonly"})
	if err != nil || len(apps) != 1 || apps[0].Cask != "firefox" || apps[0].Name != "Firefox" {
		t.Fatalf("apps = %+v, err %v", apps, err)
	}
	if apps, err = a.RunningApps(nil); err != nil || apps == nil || len(apps) != 0 {
		t.Errorf("no casks: %#v, %v", apps, err)
	}
	if _, err = a.RunningApps([]string{"--evil"}); err == nil {
		t.Error("a name that looks like a flag must be refused")
	}
}

func TestRunningAppsAsksBrewAboutACaskOnce(t *testing.T) {
	a, _ := runningApp(t, firefoxProc)
	calls := 0
	inner := a.running.info
	a.running.info = func(ctx context.Context, names []string) ([]brew.BrewPackage, error) {
		calls++
		return inner(ctx, names)
	}
	for range 3 {
		if _, err := a.RunningApps([]string{"firefox"}); err != nil {
			t.Fatal(err)
		}
	}
	if calls != 1 {
		t.Errorf("brew asked %d times", calls)
	}
}

func TestRunningAppsFailsWhenBrewDoes(t *testing.T) {
	a, _ := runningApp(t, firefoxProc)
	a.running.info = func(context.Context, []string) ([]brew.BrewPackage, error) { return nil, errors.New("no brew") }
	if _, err := a.RunningApps([]string{"firefox"}); err == nil {
		t.Error("want the error")
	}
}

func TestQuitAppsAsksPolitelyAndWaitsForThemToGo(t *testing.T) {
	a, o := runningApp(t, firefoxProc, zoomProc)
	q := &politeQuitter{procs: o}
	a.running.quitter = q
	res, err := a.QuitApps([]string{"firefox", "zoom"})
	if err != nil || len(res.Asked) != 2 || len(res.StillOpen) != 0 {
		t.Fatalf("res = %+v, err %v", res, err)
	}
	if !slices.Equal(q.asked, []string{"Firefox", "zoom.us"}) {
		t.Errorf("asked %v", q.asked)
	}
}

func TestQuitAppsReportsAnAppThatIsStillOpen(t *testing.T) {
	a, o := runningApp(t, firefoxProc, zoomProc)
	a.running.quitter = &politeQuitter{procs: o, stays: map[string]bool{"zoom.us": true}}
	res, err := a.QuitApps([]string{"firefox", "zoom"})
	if err != nil || len(res.StillOpen) != 1 || res.StillOpen[0].Cask != "zoom" || len(res.Asked) != 2 {
		t.Fatalf("res = %+v, err %v", res, err)
	}
}

func TestQuitAppsWithNothingOpenAsksNothing(t *testing.T) {
	a, o := runningApp(t, "/sbin/launchd")
	q := &politeQuitter{procs: o}
	a.running.quitter = q
	res, err := a.QuitApps([]string{"firefox"})
	if err != nil || len(res.Asked) != 0 || len(q.asked) != 0 || res.Asked == nil || res.StillOpen == nil {
		t.Errorf("res = %#v, asked %v, err %v", res, q.asked, err)
	}
}

func TestQuitAppsSaysWhenAnAppRefusedAndStayed(t *testing.T) {
	a, o := runningApp(t, firefoxProc)
	a.running.quitter = &politeQuitter{procs: o, stays: map[string]bool{"Firefox": true}, err: errors.New("Firefox isn't open")}
	res, err := a.QuitApps([]string{"firefox"})
	if err == nil || len(res.StillOpen) != 1 {
		t.Errorf("res = %+v, err %v", res, err)
	}
}

// In dry run the real quitter is never reached, and the log says what it would do.
func TestDryRunNeverQuitsARealApp(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, _ := runningApp(t, firefoxProc)
	a.running.quitter = nil // the default: Ask, which skips in dry run
	res, err := a.QuitApps([]string{"firefox"})
	if err != nil || len(res.Asked) != 1 || len(res.StillOpen) != 1 {
		t.Errorf("res = %+v, err %v", res, err)
	}
}

func TestUpgradeOfACaskPrintsAWarningWhileItsAppIsOpen(t *testing.T) {
	a, o := runningApp(t, firefoxProc)
	f := &fakeJobs{}
	a.runner = f
	a.Upgrade("firefox", true)
	if len(f.notes) != 1 || f.notes[0] == nil {
		t.Fatalf("notes = %v", f.notes)
	}
	lines := f.notes[0]()
	if len(lines) != 1 || !strings.Contains(lines[0], "Firefox is still open") {
		t.Errorf("lines = %v", lines)
	}
	// Asked when the job runs: once the app is closed there is nothing to say.
	o.close("/Applications/Firefox.app")
	if lines := f.notes[0](); len(lines) != 0 {
		t.Errorf("lines = %v", lines)
	}
	// A formula has no app.
	f2 := &fakeJobs{}
	a.runner = f2
	fakeInstalled(t, func(string) (string, error) { return "1", nil })
	a.Upgrade("jq", false)
	if len(f2.notes) != 1 || f2.notes[0] != nil {
		t.Errorf("formula notes = %v", f2.notes)
	}
}

func TestUpgradeAllNamesEveryOpenCaskApp(t *testing.T) {
	versionsFake(t, map[string]string{})
	real := outdatedList
	t.Cleanup(func() { outdatedList = real })
	outdatedList = func(context.Context, brew.Greedy) ([]brew.OutdatedPackage, error) {
		return []brew.OutdatedPackage{
			{Name: "firefox", IsCask: true, CurrentVersion: "2", InstalledVersions: []string{"1"}},
			{Name: "zoom", IsCask: true, CurrentVersion: "2", InstalledVersions: []string{"1"}},
			{Name: "jq", CurrentVersion: "2", InstalledVersions: []string{"1"}},
		}, nil
	}
	a, _ := runningApp(t, firefoxProc, zoomProc)
	f := &fakeJobs{}
	a.runner = f
	a.UpgradeAll(brew.Greedy{})
	if len(f.notes) != 1 {
		t.Fatalf("notes = %v", f.notes)
	}
	lines := f.notes[0]()
	if len(lines) != 1 || !strings.Contains(lines[0], "Firefox, zoom.us are still open") {
		t.Errorf("lines = %v", lines)
	}
	apps, err := a.RunningAppsForUpgradeAll(brew.Greedy{})
	if err != nil || len(apps) != 2 {
		t.Errorf("apps = %+v, err %v", apps, err)
	}
	// A snoozed cask isn't upgraded, so its open app isn't mentioned.
	_ = a.store.Snooze("cask:zoom", time.Now().Add(time.Hour))
	apps, _ = a.RunningAppsForUpgradeAll(brew.Greedy{})
	if len(apps) != 1 || apps[0].Cask != "firefox" {
		t.Errorf("apps = %+v", apps)
	}
}

func TestOneCaskBrewWillNotReadDoesNotHideTheOthers(t *testing.T) {
	a, _ := runningApp(t, firefoxProc)
	inner := a.running.info
	a.running.info = func(ctx context.Context, names []string) ([]brew.BrewPackage, error) {
		if slices.Contains(names, "untrusted") {
			return nil, errors.New("Refusing to load cask from untrusted tap")
		}
		return inner(ctx, names)
	}
	apps, err := a.RunningApps([]string{"untrusted", "firefox"})
	if err != nil || len(apps) != 1 || apps[0].Cask != "firefox" {
		t.Fatalf("apps = %+v, err %v", apps, err)
	}
	if _, err := a.RunningApps([]string{"untrusted", "untrusted2"}); err == nil {
		t.Error("when every cask fails the error is reported")
	}
}

func TestMeadIsNeverListedOrQuitByItself(t *testing.T) {
	const meadProc = "/Applications/mead.app/Contents/MacOS/mead"
	a, o := runningApp(t, firefoxProc, meadProc)
	inner := a.running.info
	a.running.info = func(ctx context.Context, names []string) ([]brew.BrewPackage, error) {
		out, _ := inner(ctx, names)
		for _, n := range names {
			if n == "mead" {
				out = append(out, brew.BrewPackage{Name: "mead", FullName: "dakilloth/mead/mead", IsCask: true, AppPaths: []string{"mead.app"}})
			}
		}
		return out, nil
	}
	apps, err := a.RunningApps([]string{"mead", "firefox"})
	if err != nil || len(apps) != 1 || apps[0].Cask != "firefox" {
		t.Fatalf("apps = %+v, err %v", apps, err)
	}
	q := &politeQuitter{procs: o}
	a.running.quitter = q
	if _, err := a.QuitApps([]string{"mead", "firefox"}); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(q.asked, []string{"Firefox"}) {
		t.Errorf("asked %v", q.asked)
	}
}
