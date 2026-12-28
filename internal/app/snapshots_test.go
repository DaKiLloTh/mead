package app

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/jobs"
	"mead/internal/move"
	"mead/internal/snapshots"
	"mead/internal/store"
)

const (
	snapDumpThen = "tap \"hashicorp/tap\"\nbrew \"git\"\nbrew \"jq\"\ncask \"firefox\"\nmas \"Xcode\", id: 497799835\n"
	snapDumpNow  = "tap \"hashicorp/tap\"\nbrew \"git\"\nbrew \"wget\"\ncask \"firefox\"\ncask \"iterm2\"\nmas \"Xcode\", id: 497799835\n"
)

func pkg(name string, cask bool, version string) brew.BrewPackage {
	return brew.BrewPackage{Name: name, IsCask: cask, InstalledVersion: version, Installed: true, InstalledOnRequest: true}
}

// snapApp is an App whose snapshots go to a temp folder and whose "brew
// bundle dump" is a fake that says what is installed now.
type snapApp struct {
	*App
	dump  string
	pkgs  []brew.BrewPackage
	err   error
	calls atomic.Int32
	clock time.Time
}

func newSnapApp(t *testing.T) *snapApp {
	t.Helper()
	s := &snapApp{App: &App{store: store.NewInMemory()}, dump: snapDumpThen, clock: time.Date(2026, 12, 20, 9, 0, 0, 0, time.Local)}
	s.pkgs = []brew.BrewPackage{pkg("git", false, "2.50"), pkg("jq", false, "1.7"), pkg("firefox", true, "140")}
	s.snapshots.dir = filepath.Join(t.TempDir(), "snapshots")
	s.snapshots.source = func(context.Context) (string, []brew.BrewPackage, error) {
		s.calls.Add(1)
		return s.dump, s.pkgs, s.err
	}
	s.snapshots.now = func() time.Time { return s.clock }
	return s
}

func (s *snapApp) advance(d time.Duration) { s.clock = s.clock.Add(d) }

func TestSaveAndListSnapshots(t *testing.T) {
	s := newSnapApp(t)
	info, err := s.SaveSnapshot()
	if err != nil || info.Reason != snapshots.ReasonManual || info.Counts.Formulae != 2 || info.Counts.Casks != 1 || info.Counts.Taps != 1 || info.Counts.Mas != 1 || !info.Change.First {
		t.Fatalf("info = %+v, %v", info, err)
	}
	s.advance(time.Minute)
	s.dump = snapDumpNow
	s.pkgs = []brew.BrewPackage{pkg("git", false, "2.51"), pkg("wget", false, "1.2"), pkg("firefox", true, "140"), pkg("iterm2", true, "3.5")}
	second, err := s.SaveSnapshot()
	if err != nil || second.Change.Added != 2 || second.Change.Removed != 1 || second.Change.Updated != 1 {
		t.Fatalf("second = %+v, %v", second, err)
	}
	l, err := s.Snapshots()
	if err != nil || len(l) != 2 || l[0].ID != second.ID {
		t.Errorf("list = %+v, %v", l, err)
	}
	set, err := s.SnapshotSettings()
	if err != nil || set.Count != 2 || set.Bytes == 0 || !set.Auto || set.Keep != snapshots.DefaultKeep || set.Dir != s.snapshots.dir {
		t.Errorf("settings = %+v, %v", set, err)
	}
	// The files are in the folder, as a plain Brewfile and a sidecar.
	if b, err := os.ReadFile(filepath.Join(s.snapshots.dir, info.ID+".Brewfile")); err != nil || string(b) != snapDumpThen {
		t.Errorf("Brewfile = %q, %v", b, err)
	}
}

func TestSnapshotErrorsAreReported(t *testing.T) {
	s := newSnapApp(t)
	s.err = errors.New("brew is broken")
	if _, err := s.SaveSnapshot(); err == nil || !strings.Contains(err.Error(), "broken") {
		t.Errorf("err = %v", err)
	}
	if l, _ := s.Snapshots(); len(l) != 0 {
		t.Errorf("a failed snapshot was kept: %+v", l)
	}
	noDir := &App{store: store.NewInMemory()}
	if _, err := noDir.Snapshots(); err == nil {
		t.Error("an app with no data folder lists snapshots")
	}
	if _, err := noDir.SaveSnapshot(); err == nil {
		t.Error("an app with no data folder saves snapshots")
	}
	if _, err := noDir.SnapshotSettings(); err == nil || noDir.SetSnapshotSettings(true, 5) == nil || noDir.DeleteSnapshot("20261220-090000") == nil {
		t.Error("no data folder: want errors")
	}
	if noDir.autoSnapshot(context.Background(), jobs.ChangeInfo{Title: "Install a"}) {
		t.Error("auto snapshot with no folder")
	}
}

func TestKeepSettingTrimsOldSnapshots(t *testing.T) {
	s := newSnapApp(t)
	for i := 0; i < 5; i++ {
		s.advance(time.Hour)
		if _, err := s.SaveSnapshot(); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.SetSnapshotSettings(true, 3); err != nil {
		t.Fatal(err)
	}
	if l, _ := s.Snapshots(); len(l) != 3 {
		t.Fatalf("kept %d", len(l))
	}
	s.advance(time.Hour)
	if _, err := s.SaveSnapshot(); err != nil {
		t.Fatal(err)
	}
	l, _ := s.Snapshots()
	if len(l) != 3 || !l[0].Taken.After(l[1].Taken) {
		t.Errorf("after another: %+v", l)
	}
	for _, bad := range []int{0, -1, snapshots.MaxKeep + 1} {
		if err := s.SetSnapshotSettings(true, bad); err == nil {
			t.Errorf("keep %d accepted", bad)
		}
	}
	if set, _ := s.SnapshotSettings(); set.Keep != 3 {
		t.Errorf("keep = %d", set.Keep)
	}
}

// auto runs the before-change hook and waits for the snapshot to be written.
func (s *snapApp) auto(title string, cmds [][]string) bool {
	ok := s.autoSnapshot(context.Background(), jobs.ChangeInfo{Title: title})
	s.snapshots.wg.Wait()
	return ok
}

// autoAll is auto for the Upgrade all job.
func (s *snapApp) autoAll(title string) bool {
	ok := s.autoSnapshot(context.Background(), jobs.ChangeInfo{Title: title, UpgradeAll: true})
	s.snapshots.wg.Wait()
	return ok
}

func TestAutoSnapshotRules(t *testing.T) {
	s := newSnapApp(t)
	if !s.auto("Install a", nil) {
		t.Fatal("the first change should save a snapshot")
	}
	l, _ := s.Snapshots()
	if len(l) != 1 || l[0].Reason != snapshots.ReasonAuto {
		t.Fatalf("list = %+v", l)
	}
	// Within the hour, another change saves nothing.
	s.advance(59 * time.Minute)
	if s.auto("Uninstall b", nil) {
		t.Error("two snapshots within an hour")
	}
	// An hour later it does.
	s.advance(2 * time.Minute)
	if !s.auto("Install c", nil) {
		t.Error("no snapshot an hour on")
	}
	// Upgrade all always does, unless one was only just saved.
	s.advance(5 * time.Minute)
	if !s.autoAll("Upgrade all packages (including auto-updating casks)") {
		t.Error("no snapshot before upgrading all")
	}
	if l, _ := s.Snapshots(); l[0].Reason != snapshots.ReasonUpgradeAll {
		t.Errorf("reason = %q", l[0].Reason)
	}
	s.advance(20 * time.Second)
	if s.autoAll("Upgrade all packages") {
		t.Error("a second Upgrade all in a minute took a snapshot")
	}
	// Turned off, none are taken. Manual ones still work.
	if err := s.store.SetSnapshots(false, 0); err != nil {
		t.Fatal(err)
	}
	s.advance(5 * time.Hour)
	if s.autoAll("Upgrade all packages") {
		t.Error("snapshot taken while off")
	}
	if _, err := s.SaveSnapshot(); err != nil {
		t.Errorf("manual while off: %v", err)
	}
	// A failing snapshot is reported as not taken, never as a failure of the job.
	s.store.SetSnapshots(true, 0)
	s.advance(5 * time.Hour)
	s.err = errors.New("no brew")
	if s.auto("Install d", nil) {
		t.Error("a failed snapshot said it was saved")
	}
	if (&App{}).autoSnapshot(context.Background(), jobs.ChangeInfo{Title: "Install x"}) {
		t.Error("an app with no store took a snapshot")
	}
}

func TestSnapshotDiffAgainstNow(t *testing.T) {
	s := newSnapApp(t)
	info, _ := s.SaveSnapshot()
	s.dump = snapDumpNow
	s.pkgs = []brew.BrewPackage{pkg("git", false, "2.51"), pkg("wget", false, "1.2"), pkg("firefox", true, "140")}
	d, err := s.SnapshotDiff(info.ID)
	if err != nil {
		t.Fatal(err)
	}
	var added, removed []string
	for _, i := range d.Added {
		added = append(added, i.Kind+" "+i.Name)
	}
	for _, i := range d.Removed {
		removed = append(removed, i.Kind+" "+i.Name)
	}
	if !slices.Equal(added, []string{"brew wget", "cask iterm2"}) || !slices.Equal(removed, []string{"brew jq"}) {
		t.Errorf("added %v removed %v", added, removed)
	}
	if len(d.Updated) != 1 || d.Updated[0].Name != "git" || d.Updated[0].From != "2.50" || d.Updated[0].To != "2.51" {
		t.Errorf("updated = %+v", d.Updated)
	}
	if _, err := s.SnapshotDiff("20200101-000000"); err == nil {
		t.Error("a missing snapshot was diffed")
	}
	if _, err := s.SnapshotDiff("../../etc/passwd"); err == nil {
		t.Error("a path was diffed")
	}
	s.err = errors.New("brew is broken")
	if _, err := s.SnapshotDiff(info.ID); err == nil {
		t.Error("a diff with no brew worked")
	}
}

func TestDeleteSnapshot(t *testing.T) {
	s := newSnapApp(t)
	info, _ := s.SaveSnapshot()
	if err := s.DeleteSnapshot(info.ID); err != nil {
		t.Fatal(err)
	}
	if l, _ := s.Snapshots(); len(l) != 0 {
		t.Errorf("list = %+v", l)
	}
	if err := s.DeleteSnapshot(info.ID); err == nil {
		t.Error("deleted twice")
	}
}

func TestExportSnapshotWritesThePlainBrewfile(t *testing.T) {
	s := newSnapApp(t)
	info, _ := s.SaveSnapshot()
	real := askSavePath
	t.Cleanup(func() { askSavePath = real })
	var asked string
	dest := filepath.Join(t.TempDir(), "Brewfile")
	askSavePath = func(_, name string) (string, error) { asked = name; return dest, nil }
	got, err := s.ExportSnapshot(info.ID)
	if err != nil || got != dest || asked != "Brewfile-"+info.ID {
		t.Fatalf("export = %q, %v, asked %q", got, err, asked)
	}
	if b, _ := os.ReadFile(dest); string(b) != snapDumpThen {
		t.Errorf("file = %q", b)
	}
	askSavePath = func(string, string) (string, error) { return "", nil }
	if p, err := s.ExportSnapshot(info.ID); p != "" || err != nil {
		t.Errorf("cancel = %q, %v", p, err)
	}
	askSavePath = func(string, string) (string, error) { return filepath.Join(dest, "x"), nil }
	if _, err := s.ExportSnapshot(info.ID); err == nil {
		t.Error("an unwritable place worked")
	}
	if _, err := s.ExportSnapshot("nope"); err == nil {
		t.Error("a missing snapshot was exported")
	}
}

// restorePlan plans a bundle as this Mac would, without asking Homebrew.
func (s *snapApp) usePlanner(t *testing.T, installed []brew.BrewPackage, taps []string) {
	s.snapshots.plan = func(_ context.Context, b *move.Bundle) (move.Plan, error) {
		return planMove(b, moveInputs{
			pkgs: installed, taps: taps, arch: "arm64", mine: s.store.Snapshot(),
			avail: func(f, c []string) (map[string]brew.PackageAvailability, error) { return nil, nil },
		})
	}
}

func TestPreviewRestoreListsMissingAndExtra(t *testing.T) {
	s := newSnapApp(t)
	info, _ := s.SaveSnapshot() // git, jq, firefox, tap hashicorp/tap, mas Xcode
	s.dump = snapDumpNow
	now := []brew.BrewPackage{pkg("git", false, "2.51"), pkg("wget", false, "1.2"), pkg("firefox", true, "140"), pkg("iterm2", true, "3.5")}
	s.pkgs = now
	s.usePlanner(t, now, []string{"homebrew/core"})
	r, err := s.PreviewSnapshotRestore(info.ID)
	if err != nil {
		t.Fatal(err)
	}
	var install []string
	for _, i := range r.Plan.Install {
		install = append(install, i.Name)
	}
	if !slices.Equal(install, []string{"jq"}) {
		t.Errorf("install = %v", install)
	}
	// The App Store app is on this Mac already, so it isn't listed as missing.
	if !slices.Equal(r.Plan.TapsToAdd, []string{"hashicorp/tap"}) || len(r.Plan.Other) != 0 {
		t.Errorf("taps %v other %v", r.Plan.TapsToAdd, r.Plan.Other)
	}
	// Without it, it is.
	s.dump = strings.ReplaceAll(snapDumpNow, "mas \"Xcode\", id: 497799835\n", "")
	r, err = s.PreviewSnapshotRestore(info.ID)
	if err != nil || !slices.Equal(r.Plan.Other, []string{"mas Xcode"}) {
		t.Errorf("other = %v, %v", r.Plan.Other, err)
	}
	// Extra: what was added since. Never in the install.
	var extra []string
	for _, i := range r.Extra {
		extra = append(extra, i.Kind+" "+i.Name)
	}
	if !slices.Equal(extra, []string{"brew wget", "cask iterm2"}) {
		t.Errorf("extra = %v", extra)
	}
	if len(r.Updated) != 1 || r.Updated[0].Name != "git" {
		t.Errorf("updated = %+v", r.Updated)
	}
	if r.Info.ID != info.ID {
		t.Errorf("info = %+v", r.Info)
	}
}

func TestRestoreRefusesAnUnsafeBrewfile(t *testing.T) {
	s := newSnapApp(t)
	info, _ := s.SaveSnapshot()
	// Someone edits the file on disk to run a command.
	file := filepath.Join(s.snapshots.dir, info.ID+".Brewfile")
	if err := os.WriteFile(file, []byte("brew \"git\"\nsystem \"touch /tmp/pwned\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	s.usePlanner(t, nil, nil)
	if _, err := s.PreviewSnapshotRestore(info.ID); err == nil || !strings.Contains(err.Error(), "can't be restored") {
		t.Errorf("preview err = %v", err)
	}
	if _, err := s.PreviewSnapshotRestore("nope"); err == nil {
		t.Error("a missing snapshot was previewed")
	}
}

// brewLogging is a fake brew that logs every command it is run with.
const brewLogging = `#!/bin/sh
D="$(dirname "$0")"
echo "$@" >> "$D/log"
exit 0
`

func newRestoreApp(t *testing.T) (*snapApp, string) {
	t.Helper()
	s := newSnapApp(t)
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "brew"), []byte(brewLogging), 0o755); err != nil {
		t.Fatal(err)
	}
	var jm *jobs.Manager
	jm = jobs.NewManagerWithTools(
		func() (string, error) { return filepath.Join(dir, "brew"), nil },
		func() (string, error) { return "", os.ErrNotExist },
		func(name string, data ...any) { jm.Log().Record(name, data...) })
	s.jobs = jm
	jm.SetBeforeChange(s.autoSnapshot)
	return s, dir
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
		if ok() {
			return
		}
	}
	t.Fatalf("timed out waiting for %s", what)
}

func TestRestoreRunsOneBundleInstallThroughTheQueue(t *testing.T) {
	s, dir := newRestoreApp(t)
	info, _ := s.SaveSnapshot()
	s.usePlanner(t, []brew.BrewPackage{pkg("git", false, "2.50"), pkg("firefox", true, "140")}, []string{"hashicorp/tap"})
	s.calls.Store(0)
	s.advance(2 * time.Hour)
	id := s.RestoreSnapshot(info.ID)
	if id == "" {
		t.Fatal("no job")
	}
	logPath := filepath.Join(dir, "log")
	waitFor(t, "bundle install", func() bool { b, _ := os.ReadFile(logPath); return strings.Contains(string(b), "bundle install") })
	b, _ := os.ReadFile(logPath)
	line := strings.TrimSpace(string(b))
	// One install, no upgrades, and nothing that removes.
	if strings.Count(line, "\n") != 0 || !strings.HasPrefix(line, "bundle install --file=") || !strings.HasSuffix(line, "--no-upgrade") {
		t.Errorf("brew was run as %q", line)
	}
	for _, bad := range []string{"uninstall", "cleanup", "remove", "autoremove"} {
		if strings.Contains(line, bad) {
			t.Errorf("restore ran %s", bad)
		}
	}
	// A restore changes packages, so a snapshot of "before" was saved first.
	waitFor(t, "the before snapshot", func() bool { l, _ := s.Snapshots(); return len(l) == 2 })
}

func TestRestoreWithNothingToInstallFails(t *testing.T) {
	s, dir := newRestoreApp(t)
	info, _ := s.SaveSnapshot()
	s.usePlanner(t, []brew.BrewPackage{pkg("git", false, "2.50"), pkg("jq", false, "1.7"), pkg("firefox", true, "140")}, []string{"hashicorp/tap"})
	// Take away the mas line, so nothing at all is left to install.
	file := filepath.Join(s.snapshots.dir, info.ID+".Brewfile")
	_ = os.WriteFile(file, []byte("brew \"git\"\ncask \"firefox\"\n"), 0o600)
	s.RestoreSnapshot(info.ID)
	time.Sleep(150 * time.Millisecond)
	if b, _ := os.ReadFile(filepath.Join(dir, "log")); strings.Contains(string(b), "bundle") {
		t.Errorf("brew ran: %q", b)
	}
	if id := s.RestoreSnapshot("nope"); id == "" {
		t.Error("a missing snapshot gave no failed job")
	}
	if id := (&App{jobs: s.jobs, store: store.NewInMemory()}).RestoreSnapshot(info.ID); id == "" {
		t.Error("no data folder gave no failed job")
	}
}

func TestEachJobBatchSavesAtMostOneSnapshotAnHour(t *testing.T) {
	s, dir := newRestoreApp(t)
	logPath := filepath.Join(dir, "log")
	run := func(f func() string) {
		id := f()
		waitFor(t, "job "+id, func() bool {
			for _, e := range s.jobs.Log().Recent(20) {
				if e.ID == id && (e.Status == "succeeded" || e.Status == "failed") {
					return true
				}
			}
			return false
		})
	}
	run(func() string { return s.jobs.Start("Install a", "install", "a") })
	run(func() string { return s.jobs.Start("Install b", "install", "b") })
	if l, _ := s.Snapshots(); len(l) != 1 || l[0].Reason != snapshots.ReasonAuto {
		t.Fatalf("after two installs: %+v", l)
	}
	run(func() string { return s.jobs.Start("Pin a", "pin", "a") })
	run(func() string { return s.jobs.Start("Doctor", "doctor") })
	if l, _ := s.Snapshots(); len(l) != 1 {
		t.Errorf("a pin or doctor took a snapshot: %+v", l)
	}
	s.advance(5 * time.Minute)
	run(func() string {
		return s.jobs.StartUpgradeAll("Upgrade all packages", nil, []string{"upgrade", "--formula"})
	})
	if l, _ := s.Snapshots(); len(l) != 2 || l[0].Reason != snapshots.ReasonUpgradeAll {
		t.Errorf("after Upgrade all: %+v", l)
	}
	if b, _ := os.ReadFile(logPath); !strings.Contains(string(b), "upgrade --formula") {
		t.Errorf("log = %q", b)
	}
}

func TestAutoSnapshotDoesNotHoldUpTheJobOrBreakIt(t *testing.T) {
	// The hook answers once what is installed has been read, before the
	// snapshot is written, and a failure never makes it hang.
	s := newSnapApp(t)
	s.err = errors.New("no brew")
	start := time.Now()
	if s.autoSnapshot(context.Background(), jobs.ChangeInfo{Title: "Install a"}) {
		t.Error("a failing source said a snapshot was on its way")
	}
	if time.Since(start) > 2*time.Second {
		t.Error("a failing snapshot held the job up")
	}
	s.snapshots.wg.Wait()
	if l, _ := s.Snapshots(); len(l) != 0 {
		t.Errorf("list = %+v", l)
	}
}

func TestAutoSnapshotHoldsTheJobUntilTheReadIsDone(t *testing.T) {
	s := newSnapApp(t)
	var mu sync.Mutex
	var order []string
	note := func(what string) { mu.Lock(); order = append(order, what); mu.Unlock() }
	s.snapshots.source = func(context.Context) (string, []brew.BrewPackage, error) {
		time.Sleep(300 * time.Millisecond)
		note("read done")
		return s.dump, s.pkgs, nil
	}
	if !s.autoSnapshot(context.Background(), jobs.ChangeInfo{Title: "Install a"}) {
		t.Fatal("no snapshot")
	}
	note("job starts")
	s.snapshots.wg.Wait()
	if len(order) != 2 || order[0] != "read done" || order[1] != "job starts" {
		t.Errorf("order = %v", order)
	}
	if l, _ := s.Snapshots(); len(l) != 1 {
		t.Errorf("list = %+v", l)
	}
}

func TestAutoSnapshotTakingTooLongStartsTheJobAndDropsTheSnapshot(t *testing.T) {
	s := newSnapApp(t)
	s.snapshots.hold = 50 * time.Millisecond
	s.snapshots.source = func(context.Context) (string, []brew.BrewPackage, error) {
		time.Sleep(400 * time.Millisecond)
		return s.dump, s.pkgs, nil
	}
	start := time.Now()
	if s.autoSnapshot(context.Background(), jobs.ChangeInfo{Title: "Install a"}) {
		t.Error("a snapshot that took too long was reported as on its way")
	}
	if time.Since(start) > 300*time.Millisecond {
		t.Error("the job was held past the cap")
	}
	s.snapshots.wg.Wait()
	if l, _ := s.Snapshots(); len(l) != 0 {
		t.Errorf("a snapshot that may include the change was saved: %+v", l)
	}
}

func TestAPackageNamedAllIsNotUpgradeAll(t *testing.T) {
	s := newSnapApp(t)
	for i, title := range []string{"Upgrade allure", "Upgrade all-the-icons", "Upgrade allmacs"} {
		if i == 0 && !s.auto(title, nil) {
			t.Fatal("no first snapshot")
		}
		s.advance(2 * time.Minute)
		if i > 0 && s.auto(title, nil) {
			t.Errorf("%q took a snapshot two minutes after the last", title)
		}
	}
	if l, _ := s.Snapshots(); len(l) != 1 || l[0].Reason != snapshots.ReasonAuto {
		t.Errorf("snapshots = %+v", l)
	}
	// The kind the caller gave decides, not the title.
	s.advance(2 * time.Minute)
	if !s.autoSnapshot(context.Background(), jobs.ChangeInfo{Title: "Mise a jour", UpgradeAll: true}) {
		t.Error("an Upgrade all with another title took no snapshot")
	}
	s.snapshots.wg.Wait()
	if l, _ := s.Snapshots(); l[0].Reason != snapshots.ReasonUpgradeAll {
		t.Errorf("reason = %q", l[0].Reason)
	}
}

func TestCancellingTheJobStopsTheSnapshotRead(t *testing.T) {
	s := newSnapApp(t)
	read := make(chan struct{})
	stopped := make(chan error, 1)
	s.snapshots.source = func(ctx context.Context) (string, []brew.BrewPackage, error) {
		close(read)
		<-ctx.Done()
		stopped <- ctx.Err()
		return "", nil, ctx.Err()
	}
	ctx, cancel := context.WithCancel(context.Background())
	got := make(chan bool, 1)
	go func() { got <- s.autoSnapshot(ctx, jobs.ChangeInfo{Title: "Install a"}) }()
	<-read
	cancel()
	select {
	case ok := <-got:
		if ok {
			t.Error("said a snapshot was on its way")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("the hook ignored the cancel")
	}
	select {
	case <-stopped:
	case <-time.After(2 * time.Second):
		t.Error("the read was not stopped")
	}
	s.snapshots.wg.Wait()
	if l, _ := s.Snapshots(); len(l) != 0 {
		t.Errorf("a cancelled read saved a snapshot: %+v", l)
	}
}

func TestCancelDuringTheSnapshotCancelsTheJob(t *testing.T) {
	s, dir := newRestoreApp(t)
	read := make(chan struct{}, 1)
	s.snapshots.source = func(ctx context.Context) (string, []brew.BrewPackage, error) {
		read <- struct{}{}
		<-ctx.Done()
		return "", nil, ctx.Err()
	}
	id := s.jobs.Start("Install a", "install", "a")
	<-read
	if !s.jobs.Cancel(id) {
		t.Fatal("Cancel did nothing during the snapshot")
	}
	waitFor(t, "the job to end", func() bool {
		for _, e := range s.jobs.Recent(5) {
			if e.ID == id && e.Status == "cancelled" {
				return true
			}
		}
		return false
	})
	time.Sleep(100 * time.Millisecond)
	if b, _ := os.ReadFile(filepath.Join(dir, "log")); len(b) != 0 {
		t.Errorf("brew ran: %q", b)
	}
}

// A tap added from an address makes a temporary ssh config. If the job is
// cancelled while it waits, it never runs onDone, but the file still goes.
func TestTapAddFromCleansUpWhenCancelledBeforeItStarts(t *testing.T) {
	tmp := t.TempDir()
	t.Setenv("TMPDIR", tmp)
	dir := t.TempDir()
	brewPath := filepath.Join(dir, "brew")
	if err := os.WriteFile(brewPath, []byte("#!/bin/sh\nwhile [ ! -e \""+dir+"/go\" ]; do sleep 0.01; done\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	var jm *jobs.Manager
	jm = jobs.NewManagerWithTools(func() (string, error) { return brewPath, nil }, func() (string, error) { return "", os.ErrNotExist }, func(name string, data ...any) { jm.Log().Record(name, data...) })
	a := &App{jobs: jm, store: store.NewInMemory()}
	jm.Start("Install a", "install", "a")
	id := a.TapAddFrom("a/b", "https://github.com/a/homebrew-b", false)
	files := func() []string { f, _ := filepath.Glob(filepath.Join(tmp, "mead-ssh-*")); return f }
	if len(files()) != 1 {
		t.Fatalf("temp files while waiting: %v", files())
	}
	if !jm.Cancel(id) {
		t.Fatal("not cancelled")
	}
	waitFor(t, "the temp file to go", func() bool { return len(files()) == 0 })
	_ = os.WriteFile(filepath.Join(dir, "go"), nil, 0o644)
	if h := a.store.Snapshot().History; len(h) != 0 {
		t.Errorf("history = %+v", h)
	}
}
