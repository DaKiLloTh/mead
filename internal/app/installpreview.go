package app

import (
	"context"
	"errors"
	"time"

	"mead/internal/installpreview"
)

// installPreviewTimeout is the longest a preview takes before it gives up, so
// the person is never left waiting on a slow server.
const installPreviewTimeout = 25 * time.Second

// installPreviewer is what works out previews, made the first time it's needed.
func (a *App) installPreviewer() *installpreview.Previewer {
	a.previewerOnce.Do(func() {
		if a.previewer == nil {
			a.previewer = installpreview.New(a.store.PreviewLookups)
		}
	})
	return a.previewer
}

func (a *App) previewContext() context.Context {
	if a.ctx != nil {
		return a.ctx
	}
	return context.Background()
}

// PreviewInstall works out what installing a package would do: what comes
// along, what it downloads and takes on disk, where it's from and whether it
// asks for a password. It installs nothing. A new preview replaces one that's
// still running. Vulnerabilities come later, from PreviewInstallVulns.
func (a *App) PreviewInstall(name string, isCask bool) (*installpreview.Preview, error) {
	ctx, done := a.installPreview.start(a.previewContext())
	defer done()
	ctx, cancel := context.WithTimeout(ctx, installPreviewTimeout)
	defer cancel()
	return a.installPreviewer().Preview(ctx, []installpreview.Target{{Name: name, IsCask: isCask}}, installpreview.Options{})
}

// PreviewInstallVulns checks formulae an install would add for known
// vulnerabilities, by name, so the preview can show the rest first.
func (a *App) PreviewInstallVulns(names []string) (map[string]installpreview.Vulns, error) {
	if len(names) == 0 || len(names) > 50 {
		return nil, errors.New("give up to 50 formulae to check")
	}
	ctx, cancel := context.WithTimeout(a.previewContext(), installPreviewTimeout)
	defer cancel()
	return a.installPreviewer().CheckVulns(ctx, names), nil
}

// CancelInstallPreview stops a PreviewInstall that's still running.
func (a *App) CancelInstallPreview() {
	a.installPreview.cancel()
}

// PreviewLookupsEnabled reports whether the install preview may look up sizes
// from Homebrew's registry and cask download servers.
func (a *App) PreviewLookupsEnabled() bool {
	return a.store.PreviewLookups()
}

// SetPreviewLookupsEnabled turns those lookups on or off.
func (a *App) SetPreviewLookupsEnabled(on bool) error {
	return a.store.SetPreviewLookups(on)
}
