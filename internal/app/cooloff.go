package app

import (
	"context"
	"errors"
	"time"

	"mead/internal/brew"
	"mead/internal/cooloff"
	"mead/internal/releasenotes"
	"mead/internal/security"
	"mead/internal/store"
)

// outdatedList is brew's outdated list. A variable so tests can fake Homebrew.
var outdatedList = brew.Outdated

func (a *App) coolOff() *cooloff.Holder {
	a.holdOnce.Do(func() {
		a.holder = &cooloff.Holder{
			Settings: a.store.CoolOffDays,
			Seen:     a.store.FirstSeen,
			Scan:     security.ScanVulnerabilities,
			Now:      time.Now,
		}
	})
	return a.holder
}

// outdatedHeld is what brew says is outdated, with the wait from Settings
// applied. It also notes any versions mead hasn't seen yet, which starts their
// wait.
func (a *App) outdatedHeld(ctx context.Context, greedy brew.Greedy) ([]brew.OutdatedPackage, error) {
	pkgs, err := outdatedList(ctx, greedy)
	if err != nil {
		return nil, err
	}
	return a.withHolds(ctx, pkgs), nil
}

func (a *App) withHolds(ctx context.Context, pkgs []brew.OutdatedPackage) []brew.OutdatedPackage {
	cooloff.Record(a.store, pkgs, time.Now())
	return a.coolOff().Apply(ctx, pkgs)
}

// leftAlone says which packages upgrading everything skips: the snoozed ones
// and the ones still on hold.
func leftAlone(outdated []brew.OutdatedPackage, snoozed func(name string, isCask bool) bool) func(name string, isCask bool) bool {
	held := map[string]bool{}
	for _, p := range outdated {
		if p.HeldDays > 0 {
			held[store.PkgKey(p.Name, p.IsCask)] = true
		}
	}
	return func(name string, isCask bool) bool {
		return snoozed(name, isCask) || held[store.PkgKey(name, isCask)]
	}
}

// ReleaseNotes is what's new in a package's update, from its GitHub releases
// when its homepage or source is on github.com. The page asks for it when the
// user opens a package's notes.
func (a *App) ReleaseNotes(name string, isCask bool) (releasenotes.Notes, error) {
	if err := brew.ValidName(name); err != nil {
		return releasenotes.Notes{}, err
	}
	lookup, client := a.lookup, a.releases
	if lookup == nil {
		lookup = brew.GetInfo
	}
	if client == nil {
		client = releasenotes.Default
	}
	p, err := lookup(a.ctx, name, isCask)
	if err != nil {
		return releasenotes.Notes{}, err
	}
	notes, err := client.ForPackage(a.ctx, p)
	if errors.Is(err, releasenotes.ErrRateLimited) {
		// An answer and not a failure, so the page can point at the GitHub token setting.
		notes.RateLimited = true
		return notes, nil
	}
	return notes, err
}
