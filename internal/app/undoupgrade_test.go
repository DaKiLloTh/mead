package app

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/store"
)

func fakeInstalled(t *testing.T, fn func(name string) (string, error)) {
	t.Helper()
	real := installedVersions
	installedVersions = func(_ context.Context, names []string) (map[string]string, error) {
		out := map[string]string{}
		for _, n := range names {
			v, err := fn(n)
			if err != nil {
				return nil, err
			}
			if v != "" {
				out[n] = v
			}
		}
		return out, nil
	}
	t.Cleanup(func() { installedVersions = real })
}

func lastEntry(t *testing.T, a *App) store.HistoryEntry {
	t.Helper()
	h := a.store.Snapshot().History
	if len(h) == 0 {
		t.Fatal("no history entry")
	}
	return h[len(h)-1]
}

func TestRecordUpgradeNotesVersions(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	fakeInstalled(t, func(string) (string, error) { return "2.0", nil })
	a.recordUpgrade("jq", "1.7")(true)
	if e := lastEntry(t, a); e.From != "1.7" || e.To != "2.0" || e.Action != "upgrade" || !e.Success {
		t.Errorf("entry = %+v", e)
	}
}

func TestRecordUpgradeLeavesVersionsOutWhenUnknown(t *testing.T) {
	cases := map[string]struct {
		from    string
		success bool
		now     func(string) (string, error)
	}{
		"failed":        {"1.7", false, func(string) (string, error) { return "2.0", nil }},
		"no before":     {"", true, func(string) (string, error) { return "2.0", nil }},
		"unchanged":     {"1.7", true, func(string) (string, error) { return "1.7", nil }},
		"brew failed":   {"1.7", true, func(string) (string, error) { return "", errors.New("boom") }},
		"not installed": {"1.7", true, func(string) (string, error) { return "", nil }},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			a := &App{store: store.NewInMemory()}
			fakeInstalled(t, c.now)
			a.recordUpgrade("jq", c.from)(c.success)
			if e := lastEntry(t, a); e.From != "" || e.To != "" || e.Success != c.success {
				t.Errorf("entry = %+v", e)
			}
		})
	}
}

func TestVersionBeforeIsBlankOnError(t *testing.T) {
	a := &App{}
	fakeInstalled(t, func(string) (string, error) { return "", errors.New("no brew") })
	if v := a.versionBefore("jq"); v != "" {
		t.Errorf("versionBefore = %q", v)
	}
	fakeInstalled(t, func(string) (string, error) { return "1.7", nil })
	if v := a.versionBefore("jq"); v != "1.7" {
		t.Errorf("versionBefore = %q", v)
	}
}

// fakeJobs records what the upgrade calls start, and never runs brew.
type fakeJobs struct {
	titles   []string
	args     [][]string
	cmds     [][][]string
	onDone   func(bool)
	failures []string
	// notes are the notes the jobs were given, which a test calls to see what
	// the job would print first (nil for a job with none).
	notes []func() []string
}

func (f *fakeJobs) Fail(title, msg string) string {
	f.failures = append(f.failures, title+": "+msg)
	return "failed"
}

func (f *fakeJobs) StartTracked(title string, onDone func(bool), args ...string) string {
	f.titles, f.args, f.onDone = append(f.titles, title), append(f.args, args), onDone
	return "job"
}

func (f *fakeJobs) StartSequence(title string, onDone func(bool), cmds ...[]string) string {
	f.titles, f.cmds, f.onDone = append(f.titles, title), append(f.cmds, cmds), onDone
	return "job"
}

func (f *fakeJobs) StartUpgradeAll(title string, onDone func(bool), cmds ...[]string) string {
	return f.StartSequence(title, onDone, cmds...)
}

func (f *fakeJobs) StartTrackedNoted(title string, note func() []string, onDone func(bool), args ...string) string {
	f.notes = append(f.notes, note)
	return f.StartTracked(title, onDone, args...)
}

func (f *fakeJobs) StartUpgradeAllNoted(title string, note func() []string, onDone func(bool), cmds ...[]string) string {
	f.notes = append(f.notes, note)
	return f.StartSequence(title, onDone, cmds...)
}

// versionsFake serves installed versions from a map that a test changes to
// stand for the upgrade, and counts the brew calls.
func versionsFake(t *testing.T, m map[string]string) *int {
	t.Helper()
	calls := 0
	real := installedVersions
	installedVersions = func(_ context.Context, names []string) (map[string]string, error) {
		calls++
		out := map[string]string{}
		for k, v := range m {
			if len(names) == 0 || slices.Contains(names, k) {
				out[k] = v
			}
		}
		return out, nil
	}
	t.Cleanup(func() { installedVersions = real })
	return &calls
}

func history(a *App) map[string]store.HistoryEntry {
	out := map[string]store.HistoryEntry{}
	for _, e := range a.store.Snapshot().History {
		out[e.Name] = e
	}
	return out
}

// Upgrading many formulae reads versions with one brew call before and one
// after, not one per formula.
func TestUpgradeFormulaeReadsVersionsInOneCall(t *testing.T) {
	names := []string{"a", "b", "c", "d", "e"}
	m := map[string]string{}
	for _, n := range names {
		m[n] = "1"
	}
	calls := versionsFake(t, m)
	f := &fakeJobs{}
	a := &App{store: store.NewInMemory(), runner: f}
	a.UpgradeFormulae(names)
	if *calls != 1 {
		t.Errorf("%d brew calls before the job", *calls)
	}
	for _, n := range names {
		m[n] = "2"
	}
	f.onDone(true)
	if *calls != 2 {
		t.Errorf("%d brew calls in all", *calls)
	}
	h := history(a)
	if len(h) != 5 || h["c"].From != "1" || h["c"].To != "2" {
		t.Errorf("history = %+v", h)
	}
}

// Upgrade all notes the formulae that changed, with their versions.
func TestUpgradeAllRecordsVersionsOfWhatChanged(t *testing.T) {
	m := map[string]string{"jq": "1", "wget": "5", "git": "2"}
	versionsFake(t, m)
	realOutdated := outdatedList
	outdatedList = func(context.Context, brew.Greedy) ([]brew.OutdatedPackage, error) { return nil, nil }
	t.Cleanup(func() { outdatedList = realOutdated })
	f := &fakeJobs{}
	a := &App{store: store.NewInMemory(), runner: f}
	a.UpgradeAll(brew.Greedy{})
	if len(f.cmds) != 1 {
		t.Fatalf("started %v, failed %v", f.titles, f.failures)
	}
	m["jq"], m["git"] = "1.1", "2" // wget isn't touched
	m["new"] = "9"                 // installed since, so nothing to say what it was
	f.onDone(true)
	h := history(a)
	if e := h["jq"]; e.From != "1" || e.To != "1.1" || !e.Success || e.Action != "upgrade" {
		t.Errorf("jq = %+v", e)
	}
	if _, ok := h["wget"]; ok {
		t.Error("an unchanged formula got an entry")
	}
	if _, ok := h["new"]; ok {
		t.Error("a new formula got an entry")
	}
	if e := h["all packages"]; e.Action != "upgrade" || !e.Success {
		t.Errorf("summary = %+v", e)
	}
}

// With a wait on, Upgrade all goes through the holds: held and snoozed
// packages are left out, and with nothing left it says so.
func TestUpgradeAllThroughTheAppLeavesOutWhatIsHeld(t *testing.T) {
	versionsFake(t, map[string]string{})
	realOutdated := outdatedList
	t.Cleanup(func() { outdatedList = realOutdated })
	outdatedList = func(context.Context, brew.Greedy) ([]brew.OutdatedPackage, error) {
		return []brew.OutdatedPackage{
			{Name: "wget", CurrentVersion: "2", InstalledVersions: []string{"1"}},
			{Name: "curl", CurrentVersion: "9", InstalledVersions: []string{"8"}},
			{Name: "jq", CurrentVersion: "2", InstalledVersions: []string{"1"}},
		}, nil
	}
	a := holdingApp(t, 3)
	f := &fakeJobs{}
	a.runner = f
	_ = a.store.Snooze("formula:jq", time.Now().Add(time.Hour))
	a.UpgradeAll(brew.Greedy{})
	if len(f.cmds) != 1 || len(f.cmds[0]) != 1 || f.cmds[0][0][len(f.cmds[0][0])-1] != "curl" {
		t.Errorf("commands = %v, failures %v", f.cmds, f.failures)
	}
	// Everything held: nothing to run.
	f = &fakeJobs{}
	a.runner = f
	outdatedList = func(context.Context, brew.Greedy) ([]brew.OutdatedPackage, error) {
		return []brew.OutdatedPackage{{Name: "wget", CurrentVersion: "2", InstalledVersions: []string{"1"}}}, nil
	}
	a.UpgradeAll(brew.Greedy{})
	if len(f.cmds) != 0 || len(f.failures) != 1 || !strings.Contains(f.failures[0], nothingToUpgrade) {
		t.Errorf("started %v, failures %v", f.cmds, f.failures)
	}
	// And when brew can't list what's outdated.
	outdatedList = func(context.Context, brew.Greedy) ([]brew.OutdatedPackage, error) { return nil, errors.New("boom") }
	f = &fakeJobs{}
	a.runner = f
	a.UpgradeAll(brew.Greedy{})
	if len(f.failures) != 1 || !strings.Contains(f.failures[0], "boom") {
		t.Errorf("failures %v", f.failures)
	}
}

func TestPreviewUpgradeAllUsesTheHolds(t *testing.T) {
	realOutdated := outdatedList
	t.Cleanup(func() { outdatedList = realOutdated })
	outdatedList = func(context.Context, brew.Greedy) ([]brew.OutdatedPackage, error) {
		return []brew.OutdatedPackage{{Name: "wget", CurrentVersion: "2", InstalledVersions: []string{"1"}}}, nil
	}
	a := holdingApp(t, 3)
	if _, err := a.PreviewUpgradeAll(brew.Greedy{}); err == nil || !strings.Contains(err.Error(), nothingToUpgrade) {
		t.Errorf("err = %v", err)
	}
	outdatedList = func(context.Context, brew.Greedy) ([]brew.OutdatedPackage, error) { return nil, errors.New("boom") }
	if _, err := a.PreviewUpgradeAll(brew.Greedy{}); err == nil || err.Error() != "boom" {
		t.Errorf("err = %v", err)
	}
}

func TestOldSingleUpgradeStillRecordsVersions(t *testing.T) {
	m := map[string]string{"jq": "1"}
	versionsFake(t, m)
	f := &fakeJobs{}
	a := &App{store: store.NewInMemory(), runner: f}
	a.Upgrade("jq", false)
	m["jq"] = "2"
	f.onDone(true)
	if e := history(a)["jq"]; e.From != "1" || e.To != "2" {
		t.Errorf("entry = %+v", e)
	}
}
