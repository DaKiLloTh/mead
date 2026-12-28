package app

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	"mead/internal/brew"
	"mead/internal/jobs"
	"mead/internal/move"
	"mead/internal/security"
	"mead/internal/snapshots"
)

// ---- Brewfile snapshots: dated copies of what is installed ----
//
// A snapshot is a Brewfile from `brew bundle dump` plus the version of every
// installed package, kept in mead's own data folder on this Mac and nowhere
// else. mead saves one before it changes packages (at most one an hour, and
// always before Upgrade all), and the person can save one by hand.

const (
	// autoSnapshotEvery is the least time between snapshots mead takes on its own.
	autoSnapshotEvery = time.Hour
	// upgradeAllSnapshotEvery is the same for Upgrade all, which always gets
	// one unless a snapshot was only just taken (a double click, say).
	upgradeAllSnapshotEvery = time.Minute
	// snapshotTimeout is the longest taking one can run.
	snapshotTimeout = 40 * time.Second
	// snapshotHold is the longest a job waits for what is installed to be read.
	snapshotHold = 10 * time.Second

	restoreTitle = "Restore snapshot"
)

type snapshotState struct {
	mu sync.Mutex
	// dir replaces the snapshots folder, in tests.
	dir string
	// source replaces where the Brewfile and the installed packages come from, in tests.
	source func(ctx context.Context) (string, []brew.BrewPackage, error)
	// plan replaces how a Brewfile is planned against this Mac, in tests.
	plan func(ctx context.Context, b *move.Bundle) (move.Plan, error)
	// hold replaces snapshotHold, in tests.
	hold time.Duration
	// wg counts snapshots being taken in the background.
	wg sync.WaitGroup
	// now replaces the clock, in tests.
	now func() time.Time
}

func (a *App) snapshotNow() time.Time {
	if a.snapshots.now != nil {
		return a.snapshots.now()
	}
	return time.Now()
}

// snapshotDir is the folder the snapshots are in.
func (a *App) snapshotDir() (string, error) {
	if a.snapshots.dir != "" {
		return a.snapshots.dir, nil
	}
	if a.store != nil && a.store.Dir() != "" {
		return filepath.Join(a.store.Dir(), snapshots.FolderName), nil
	}
	return "", errors.New("mead has nowhere to keep snapshots on this Mac")
}

// snapshotSource reads what is installed: the Brewfile brew would write, and
// every package with its version. It only reads. The two reads run side by
// side. ready, when set, is called once with whether the versions were read:
// that is the point after which a job may start, because what is installed
// has been seen.
func (a *App) snapshotSource(ctx context.Context, ready func(ok bool)) (string, []brew.BrewPackage, error) {
	if a.snapshots.source != nil {
		text, pkgs, err := a.snapshots.source(ctx)
		if ready != nil {
			ready(err == nil)
		}
		return text, pkgs, err
	}
	type dumped struct {
		text string
		err  error
	}
	dump := make(chan dumped, 1)
	go func() {
		text, err := brew.ReadBrewfile(ctx)
		dump <- dumped{text, err}
	}()
	pkgs, err := brew.ListInstalled(ctx)
	d := <-dump
	// Both reads are done, so what is installed has been seen in full.
	if ready != nil {
		ready(err == nil && d.err == nil)
	}
	if err != nil {
		return "", nil, err
	}
	if d.err != nil {
		return "", nil, d.err
	}
	return d.text, pkgs, nil
}

// SnapshotSettings says where snapshots are kept and how they are set up.
type SnapshotSettings struct {
	Dir string `json:"dir"`
	// Auto is true when mead saves one before it changes packages.
	Auto bool `json:"auto"`
	// Keep is how many it keeps.
	Keep    int `json:"keep"`
	Default int `json:"default"`
	Max     int `json:"max"`
	// Count and Bytes are what is kept now.
	Count int   `json:"count"`
	Bytes int64 `json:"bytes"`
}

// SnapshotSettings reads the settings and what is kept.
func (a *App) SnapshotSettings() (SnapshotSettings, error) {
	dir, err := a.snapshotDir()
	if err != nil {
		return SnapshotSettings{}, err
	}
	auto, keep := a.store.Snapshots()
	if keep <= 0 {
		keep = snapshots.DefaultKeep
	}
	s := SnapshotSettings{Dir: dir, Auto: auto, Keep: keep, Default: snapshots.DefaultKeep, Max: snapshots.MaxKeep}
	for _, i := range snapshots.List(dir) {
		s.Count++
		s.Bytes += i.Bytes
	}
	return s, nil
}

// SetSnapshotSettings turns saving a snapshot before changes on or off and
// sets how many to keep. Keeping fewer than there are removes the oldest.
func (a *App) SetSnapshotSettings(auto bool, keep int) error {
	if keep < 1 || keep > snapshots.MaxKeep {
		return fmt.Errorf("keep between 1 and %d snapshots", snapshots.MaxKeep)
	}
	dir, err := a.snapshotDir()
	if err != nil {
		return err
	}
	if err := a.store.SetSnapshots(auto, keep); err != nil {
		return err
	}
	a.snapshots.mu.Lock()
	defer a.snapshots.mu.Unlock()
	snapshots.Prune(dir, keep)
	return nil
}

// Snapshots lists the snapshots, newest first.
func (a *App) Snapshots() ([]snapshots.Info, error) {
	dir, err := a.snapshotDir()
	if err != nil {
		return nil, err
	}
	return snapshots.List(dir), nil
}

// takeSnapshot saves a snapshot of what is installed now.
func (a *App) takeSnapshot(ctx context.Context, reason string, ready func(ok bool)) (*snapshots.Info, error) {
	dir, err := a.snapshotDir()
	if err != nil {
		if ready != nil {
			ready(false)
		}
		return nil, err
	}
	text, pkgs, err := a.snapshotSource(ctx, ready)
	if err != nil {
		return nil, err
	}
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	a.snapshots.mu.Lock()
	defer a.snapshots.mu.Unlock()
	_, keep := a.store.Snapshots()
	info, err := snapshots.Take(dir, snapshots.Input{Brewfile: text, Pkgs: pkgs, Reason: reason, Now: a.snapshotNow()}, keep)
	if err != nil {
		return nil, err
	}
	return &info, nil
}

// SaveSnapshot saves a snapshot now, when the person asks.
func (a *App) SaveSnapshot() (*snapshots.Info, error) {
	ctx, cancel := context.WithTimeout(a.previewContext(), 2*time.Minute)
	defer cancel()
	return a.takeSnapshot(ctx, snapshots.ReasonManual, nil)
}

// autoSnapshot is what runs just before a job that changes packages: it saves
// a snapshot unless they are off or one was saved lately. It says whether it
// saved one. A snapshot that can't be taken never stops the job. It says whether the
// snapshot is on its way.
//
// Its context ends if the job is cancelled while the snapshot is read, which
// stops the read.
func (a *App) autoSnapshot(jobCtx context.Context, c jobs.ChangeInfo) bool {
	title := c.Title
	if a.store == nil {
		return false
	}
	if auto, _ := a.store.Snapshots(); !auto {
		return false
	}
	dir, err := a.snapshotDir()
	if err != nil {
		return false
	}
	reason, every := snapshots.ReasonAuto, autoSnapshotEvery
	if c.UpgradeAll {
		reason, every = snapshots.ReasonUpgradeAll, upgradeAllSnapshotEvery
	}
	if last := snapshots.Latest(dir); last != nil && a.snapshotNow().Sub(last.Taken) < every {
		return false
	}
	// The job starts once what is installed has been read in full (a second or
	// two), not when the files are written. A snapshot that fails only logs. If
	// reading takes longer than snapshotHold the job starts anyway and the
	// snapshot is dropped, so one that might include the change is never saved.
	ready := make(chan bool, 1)
	signal := func(ok bool) {
		select {
		case ready <- ok:
		default:
		}
	}
	ctx, cancel := context.WithTimeout(a.previewContext(), snapshotTimeout)
	stop := context.AfterFunc(jobCtx, cancel)
	a.snapshots.wg.Add(1)
	go func() {
		defer a.snapshots.wg.Done()
		defer cancel()
		defer stop()
		if _, err := a.takeSnapshot(ctx, reason, signal); err != nil {
			log.Printf("snapshot before %q: %v", title, err)
			signal(false)
		}
	}()
	select {
	case ok := <-ready:
		return ok
	case <-jobCtx.Done():
		return false
	case <-time.After(a.snapshotHold()):
		cancel()
		return false
	}
}

func (a *App) snapshotHold() time.Duration {
	if a.snapshots.hold > 0 {
		return a.snapshots.hold
	}
	return snapshotHold
}

// DeleteSnapshot removes a snapshot.
func (a *App) DeleteSnapshot(id string) error {
	dir, err := a.snapshotDir()
	if err != nil {
		return err
	}
	a.snapshots.mu.Lock()
	defer a.snapshots.mu.Unlock()
	return snapshots.Delete(dir, id)
}

// SnapshotDiff says how this Mac differs from a snapshot now. It only reads.
func (a *App) SnapshotDiff(id string) (*snapshots.Diff, error) {
	snap, nowText, nowPkgs, err := a.snapshotAgainstNow(id)
	if err != nil {
		return nil, err
	}
	d := snapshots.CompareNow(snap, nowText, nowPkgs)
	return &d, nil
}

func (a *App) snapshotAgainstNow(id string) (*snapshots.Snapshot, string, []brew.BrewPackage, error) {
	dir, err := a.snapshotDir()
	if err != nil {
		return nil, "", nil, err
	}
	snap, err := snapshots.Get(dir, id)
	if err != nil {
		return nil, "", nil, err
	}
	ctx, cancel := context.WithTimeout(a.previewContext(), 2*time.Minute)
	defer cancel()
	text, pkgs, err := a.snapshotSource(ctx, nil)
	if err != nil {
		return nil, "", nil, err
	}
	return snap, text, pkgs, nil
}

// SnapshotRestore is what restoring a snapshot would do. It is what the
// person approves, and Restore runs it again from the files.
type SnapshotRestore struct {
	Info snapshots.Info `json:"info"`
	// Plan is what would be installed, which is only what is missing. It
	// is the plan Move to a new Mac makes.
	Plan move.Plan `json:"plan"`
	// Extra are the packages added since the snapshot. Restore never removes
	// them. The person can choose to afterwards.
	Extra []snapshots.Item `json:"extra"`
	// Updated are packages whose version differs. Restore leaves them as they are.
	Updated []snapshots.Update `json:"updated"`
}

// bundleOf makes the bundle a snapshot's Brewfile is planned from. The
// Brewfile is checked as strictly as one that came from another Mac: it is a
// file on disk that brew would run.
func bundleOf(snap *snapshots.Snapshot) (*move.Bundle, error) {
	if err := move.CheckBrewfile(snap.Brewfile); err != nil {
		return nil, fmt.Errorf("snapshot %s can't be restored: %w", snap.ID, err)
	}
	return &move.Bundle{Brewfile: snap.Brewfile, Manifest: move.NewManifest(Version, move.ThisArch(runtime.GOARCH), false)}, nil
}

// restoreFor plans restoring a snapshot, and says how this Mac differs from it.
// App Store apps and editor extensions are handed to brew as they are, so the
// plan lists only the ones this Mac lacks.
func (a *App) restoreFor(id string) (*snapshots.Snapshot, move.Plan, snapshots.Diff, error) {
	snap, nowText, nowPkgs, err := a.snapshotAgainstNow(id)
	if err != nil {
		return nil, move.Plan{}, snapshots.Diff{}, err
	}
	b, err := bundleOf(snap)
	if err != nil {
		return nil, move.Plan{}, snapshots.Diff{}, err
	}
	ctx, cancel := context.WithTimeout(a.previewContext(), 2*time.Minute)
	defer cancel()
	plan, err := a.snapshotPlan(ctx, b)
	if err != nil {
		return nil, move.Plan{}, snapshots.Diff{}, err
	}
	d := snapshots.CompareNow(snap, nowText, nowPkgs)
	missing := map[string]bool{}
	for _, it := range d.Removed {
		missing[it.Kind+" "+it.Name] = true
	}
	other := []string{}
	for _, line := range plan.Other {
		if missing[line] {
			other = append(other, line)
		}
	}
	plan.Other = other
	return snap, plan, d, nil
}

func (a *App) snapshotPlan(ctx context.Context, b *move.Bundle) (move.Plan, error) {
	if a.snapshots.plan != nil {
		return a.snapshots.plan(ctx, b)
	}
	return a.planMoveBundle(ctx, b)
}

// PreviewSnapshotRestore works out what restoring a snapshot would install,
// and what was added since. It changes nothing.
func (a *App) PreviewSnapshotRestore(id string) (*SnapshotRestore, error) {
	snap, plan, d, err := a.restoreFor(id)
	if err != nil {
		return nil, err
	}
	r := &SnapshotRestore{Info: snap.Info, Plan: plan, Extra: []snapshots.Item{}, Updated: d.Updated}
	for _, it := range d.Added {
		if it.Kind == "brew" || it.Kind == "cask" {
			r.Extra = append(r.Extra, it)
		}
	}
	return r, nil
}

// RestoreSnapshot installs what a snapshot lists that this Mac lacks, as one
// job. It never removes anything, and leaves installed packages at the
// version they are. The plan is made again here, from the file, so what runs
// is what the checked Brewfile says.
func (a *App) RestoreSnapshot(id string) string {
	snap, plan, _, err := a.restoreFor(id)
	if err != nil {
		return a.jobs.Fail(restoreTitle, err.Error())
	}
	return a.startPlanInstall(restoreTitle+" "+snap.Taken.Local().Format("2006-01-02 15:04"), plan, false)
}

// ExportSnapshot saves a snapshot's Brewfile where the person chooses. It
// returns the path, or "" if they cancelled.
func (a *App) ExportSnapshot(id string) (string, error) {
	dir, err := a.snapshotDir()
	if err != nil {
		return "", err
	}
	snap, err := snapshots.Get(dir, id)
	if err != nil {
		return "", err
	}
	dest, err := askSavePath("Export snapshot as a Brewfile", "Brewfile-"+snap.ID)
	if err != nil || dest == "" {
		return "", err
	}
	// The file is the person's own explicit output, so it's written in dry run too.
	if err := os.WriteFile(dest, []byte(snap.Brewfile), 0o644); err != nil {
		return "", err
	}
	return dest, nil
}

// RevealSnapshots shows the snapshots folder in the file manager.
func (a *App) RevealSnapshots() error {
	dir, err := a.snapshotDir()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return security.RevealPath(a.ctx, dir)
}
