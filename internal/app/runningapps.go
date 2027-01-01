package app

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"mead/internal/brew"
	"mead/internal/runningapps"
)

const (
	// quitWait is how long mead waits for apps it asked to quit before saying
	// they are still open, such as an app asking whether to save.
	quitWait = 8 * time.Second
	// quitPoll is how often it looks again meanwhile.
	quitPoll = 400 * time.Millisecond
)

// runningState is what finding and quitting the apps of casks uses. Tests
// replace its fields, so no real process list or app is touched.
type runningState struct {
	mu sync.Mutex
	// apps remembers each cask's apps, so asking again doesn't run brew.
	apps map[string]brew.BrewPackage
	// procs lists the running processes. Nil reads them with ps.
	procs runningapps.Lister
	// quitter asks an app to quit. Nil asks it for real, except in dry run.
	quitter runningapps.Quitter
	// info reads casks. Nil asks brew.
	info func(ctx context.Context, names []string) ([]brew.BrewPackage, error)
	// bundleID reads an app's bundle identifier. Nil reads its Info.plist.
	bundleID func(ctx context.Context, appPath string) string
	// wait and poll replace quitWait and quitPoll, in tests.
	wait, poll time.Duration
}

func (a *App) finder() runningapps.Finder {
	f := runningapps.Finder{Procs: a.running.procs, BundleID: a.running.bundleID}
	if a.store != nil {
		f.Dirs = []string{a.store.CaskAppDir()}
	}
	return f
}

// caskPackages reads the casks' apps from Homebrew, once per cask.
func (a *App) caskPackages(ctx context.Context, names []string) ([]brew.BrewPackage, error) {
	a.running.mu.Lock()
	if a.running.apps == nil {
		a.running.apps = map[string]brew.BrewPackage{}
	}
	var missing []string
	for _, n := range names {
		if _, ok := a.running.apps[n]; !ok {
			missing = append(missing, n)
		}
	}
	a.running.mu.Unlock()
	if len(missing) > 0 {
		info := a.running.info
		if info == nil {
			info = brew.CaskInfos
		}
		found, err := info(ctx, missing)
		if err != nil && len(missing) > 1 {
			// One cask Homebrew won't read (from a tap it doesn't trust, say) must not hide the rest.
			var firstErr error
			found, err = nil, nil
			for _, n := range missing {
				one, oneErr := info(ctx, []string{n})
				if oneErr != nil {
					if firstErr == nil {
						firstErr = oneErr
					}
					continue
				}
				found = append(found, one...)
			}
			if len(found) == 0 {
				err = firstErr
			}
		}
		if err != nil {
			return nil, err
		}
		a.running.mu.Lock()
		for _, p := range found {
			a.running.apps[p.Name] = p
			a.running.apps[p.FullName] = p
		}
		a.running.mu.Unlock()
	}
	a.running.mu.Lock()
	defer a.running.mu.Unlock()
	out := make([]brew.BrewPackage, 0, len(names))
	for _, n := range names {
		if p, ok := a.running.apps[n]; ok {
			out = append(out, p)
		}
	}
	return out, nil
}

// openApps are the apps of these casks that are open now. It only reads.
func (a *App) openApps(ctx context.Context, casks []string) ([]runningapps.App, error) {
	if len(casks) == 0 {
		return []runningapps.App{}, nil
	}
	for _, c := range casks {
		if err := brew.ValidName(c); err != nil {
			return nil, err
		}
	}
	pkgs, err := a.caskPackages(ctx, casks)
	if err != nil {
		return nil, err
	}
	return a.finder().Find(ctx, pkgs)
}

// RunningApps says which apps of these casks are open right now, so the
// person can pick a good moment to upgrade or remove them. It only reads the
// process list.
func (a *App) RunningApps(casks []string) ([]runningapps.App, error) {
	ctx, cancel := context.WithTimeout(a.previewContext(), 30*time.Second)
	defer cancel()
	return a.openApps(ctx, casks)
}

// RunningAppsForUpgradeAll says which apps of the casks that Upgrade all
// would upgrade are open right now.
func (a *App) RunningAppsForUpgradeAll(greedy brew.Greedy) ([]runningapps.App, error) {
	ctx, cancel := context.WithTimeout(a.previewContext(), 45*time.Second)
	defer cancel()
	casks, err := a.upgradeAllCasks(ctx, greedy)
	if err != nil {
		return nil, err
	}
	return a.openApps(ctx, casks)
}

// upgradeAllCasks are the outdated casks Upgrade all would upgrade.
func (a *App) upgradeAllCasks(ctx context.Context, greedy brew.Greedy) ([]string, error) {
	outdated, err := a.outdatedHeld(ctx, greedy)
	if err != nil {
		return nil, err
	}
	skip := leftAlone(outdated, a.store.IsSnoozed)
	var casks []string
	for _, p := range outdated {
		if p.IsCask && !p.Pinned && !skip(p.Name, true) {
			casks = append(casks, p.Name)
		}
	}
	return casks, nil
}

// QuitApps asks the open apps of these casks to quit, the way choosing Quit
// from an app's menu does, and waits a few seconds for them to go. An app with
// unsaved work shows its own dialog, and stays in StillOpen until the person
// answers. Nothing is forced. It does this before a job is queued, so the queue
// never waits on a dialog.
func (a *App) QuitApps(casks []string) (runningapps.QuitResult, error) {
	ctx, cancel := context.WithTimeout(a.previewContext(), 60*time.Second)
	defer cancel()
	open, err := a.openApps(ctx, casks)
	if err != nil {
		return runningapps.QuitResult{}, err
	}
	res := runningapps.QuitResult{Asked: open, StillOpen: []runningapps.App{}}
	if len(open) == 0 {
		res.Asked = []runningapps.App{}
		return res, nil
	}
	quitter := a.running.quitter
	if quitter == nil {
		quitter = runningapps.Ask{}
	}
	var failed []string
	for _, app := range open {
		if err := quitter.Quit(ctx, app); err != nil {
			failed = append(failed, err.Error())
		}
	}
	wait, poll := a.running.wait, a.running.poll
	if wait == 0 {
		wait = quitWait
	}
	if poll == 0 {
		poll = quitPoll
	}
	deadline := time.Now().Add(wait)
	for {
		now, err := a.openApps(ctx, casks)
		if err != nil {
			return res, err
		}
		res.StillOpen = runningapps.Still(open, now)
		if len(res.StillOpen) == 0 || !time.Now().Before(deadline) {
			break
		}
		select {
		case <-ctx.Done():
			return res, ctx.Err()
		case <-time.After(poll):
		}
	}
	if len(res.StillOpen) > 0 && len(failed) > 0 {
		return res, fmt.Errorf("%s", strings.Join(failed, "; "))
	}
	return res, nil
}

// openNote is the lines a job prints first when apps of its casks are still
// open, found out when the job runs. It reads only, and never stops the job.
func (a *App) openNote(casks func(ctx context.Context) []string) func() []string {
	return func() []string {
		ctx, cancel := context.WithTimeout(a.previewContext(), 20*time.Second)
		defer cancel()
		open, err := a.openApps(ctx, casks(ctx))
		if err != nil || len(open) == 0 {
			return nil
		}
		names := make([]string, len(open))
		for i, app := range open {
			names[i] = app.Name
		}
		verb := "is"
		if len(names) > 1 {
			verb = "are"
		}
		return []string{fmt.Sprintf("Heads up: %s %s still open. Quit and reopen to use the new version.", strings.Join(names, ", "), verb)}
	}
}

// caskNote is openNote for one cask.
func (a *App) caskNote(name string) func() []string {
	return a.openNote(func(context.Context) []string { return []string{name} })
}
