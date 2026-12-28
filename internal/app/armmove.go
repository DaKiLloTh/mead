package app

import (
	"context"
	"errors"

	"mead/internal/armmove"
	"mead/internal/installpreview"
	"mead/internal/intelbrew"
	"mead/internal/move"
	"mead/internal/setupcheck"
)

const armMoveTitle = "Move to Apple Silicon"

func (a *App) armMoveSource() armmove.Source {
	src := armmove.Source{
		Version: Version,
		Mine:    a.store.Snapshot,
		Plan: func(ctx context.Context, b *move.Bundle) (move.Plan, error) {
			return a.planMoveBundle(ctx, b)
		},
		Setup: func(ctx context.Context) setupcheck.Report {
			return a.loadSetup(ctx)
		},
	}
	if a.armSource != nil {
		src = a.armSource(src)
	}
	return src
}

func (a *App) loadSetup(ctx context.Context) setupcheck.Report {
	src := setupcheck.Source{CaskAppDir: a.store.CaskAppDir()}
	if a.setupSource != nil {
		src = a.setupSource(src)
	}
	return setupcheck.Load(ctx, src)
}

func (a *App) armContext() context.Context {
	if a.ctx != nil {
		return a.ctx
	}
	return context.Background()
}

// ArmMove looks for an Intel Homebrew in /usr/local on this Apple Silicon Mac
// and says what it holds, what moving it to /opt/homebrew would install (and
// which formulae have arm64 bottles), and the commands to remove it. It only
// reads: the Intel brew is never run, and nothing is changed.
func (a *App) ArmMove() *armmove.Report {
	r := armmove.Load(a.armContext(), a.armMoveSource())
	return &r
}

// ArmMoveSizeResult is the space the Intel Homebrew uses.
type ArmMoveSizeResult struct {
	Bytes int64  `json:"bytes"`
	Human string `json:"human"`
}

// ArmMoveSize adds up the bytes the Intel Homebrew uses, which its uninstall
// would free. It reads file sizes only, and measures the Intel Homebrew's folders.
func (a *App) ArmMoveSize() (*ArmMoveSizeResult, error) {
	src := a.armMoveSource()
	prefix := src.Prefix
	if prefix == "" {
		prefix = intelbrew.Prefix
	}
	n, err := intelbrew.Size(a.armContext(), prefix)
	if err != nil {
		return nil, err
	}
	return &ArmMoveSizeResult{Bytes: n, Human: installpreview.HumanBytes(n)}, nil
}

// maxArmPreview is the most packages one preview asks the registry about.
const maxArmPreview = 150

// PreviewArmMove works out what the move would download and take on disk,
// with the install preview used for single packages. It installs nothing.
func (a *App) PreviewArmMove() (*installpreview.Preview, error) {
	r := a.ArmMove()
	if r.Plan == nil || len(r.Plan.Install) == 0 {
		return nil, errors.New("there is nothing to preview")
	}
	var targets []installpreview.Target
	for _, it := range r.Plan.Install {
		if it.Tap == "" && len(targets) < maxArmPreview {
			targets = append(targets, installpreview.Target{Name: it.Name, IsCask: it.Cask})
		}
	}
	ctx, done := a.installPreview.start(a.previewContext())
	defer done()
	ctx, cancel := context.WithTimeout(ctx, 3*installPreviewTimeout)
	defer cancel()
	return a.installPreviewer().Preview(ctx, targets, installpreview.Options{})
}

// StartArmMove installs what the Intel Homebrew had, with the Apple Silicon
// one, as one job. The plan is made again here, not taken from the screen, so
// what runs is what was checked. It refuses unless mead's own Homebrew is the
// one in /opt/homebrew, so nothing lands in /usr/local. The Intel Homebrew is
// left alone.
func (a *App) StartArmMove() string {
	r := a.ArmMove()
	switch {
	case !r.Detected:
		return a.jobs.Fail(armMoveTitle, "there is no Intel Homebrew to move")
	case !r.Ready:
		return a.jobs.Fail(armMoveTitle, "mead isn't using the Homebrew in "+r.NativePrefix+" yet, so an install would go to the wrong place")
	case r.Plan == nil:
		return a.jobs.Fail(armMoveTitle, "couldn't work out what to install: "+r.PlanError)
	}
	return a.startPlanInstall(armMoveTitle, *r.Plan, false)
}
