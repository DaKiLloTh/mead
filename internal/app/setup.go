package app

import (
	"context"

	"mead/internal/setupcheck"
)

// SetupCheck looks at how Homebrew is set up on this Mac: whether the account
// is an administrator, whether the prefix is one the user can write to, a
// non-standard prefix, more than one Homebrew, tools that hide Homebrew's on
// the PATH, a shell that doesn't know about Homebrew and casks that need a
// password. It only reads, and gives commands for the user to run themselves.
func (a *App) SetupCheck() *setupcheck.Report {
	src := setupcheck.Source{CaskAppDir: a.store.CaskAppDir()}
	if a.setupSource != nil {
		src = a.setupSource(src)
	}
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	r := setupcheck.Load(ctx, src)
	return &r
}

// SetupChecklistSeen reports whether the user has closed the first-run
// checklist of setup checks.
func (a *App) SetupChecklistSeen() bool {
	return a.store.SetupChecklistSeen()
}

// MarkSetupChecklistSeen remembers that the user has closed the first-run checklist.
func (a *App) MarkSetupChecklistSeen() error {
	return a.store.SetSetupChecklistSeen(true)
}
