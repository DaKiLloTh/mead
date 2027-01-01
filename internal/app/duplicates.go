package app

import (
	"context"
	"fmt"
	"os"
	"path/filepath"

	"mead/internal/brew"
	"mead/internal/security"
)

// duplicateSource replaces how FindDuplicates scans, in tests.
type duplicateSource func(ctx context.Context, appDirs []string) ([]brew.DuplicateGroup, error)

func (a *App) duplicateAppDirs() []string {
	dirs := []string{"/Applications"}
	if home, err := os.UserHomeDir(); err == nil {
		dirs = append(dirs, filepath.Join(home, "Applications"))
	}
	if a.store != nil {
		if d := a.store.CaskAppDir(); d != "" {
			dirs = append(dirs, d)
		}
	}
	return dirs
}

func isAppStoreCopy(path string) bool {
	_, err := os.Stat(filepath.Join(path, "Contents", "_MASReceipt", "receipt"))
	return err == nil
}

// FindDuplicates lists the packages and apps that are installed twice, with
// what each copy takes on disk. It only reads. Removing a copy is a normal
// uninstall, or TrashDuplicateApp for an app Homebrew doesn't manage.
func (a *App) FindDuplicates() ([]brew.DuplicateGroup, error) {
	return readTimeout(a.ctx, readSlow, func(ctx context.Context) ([]brew.DuplicateGroup, error) {
		if a.duplicates != nil {
			return a.duplicates(ctx, a.duplicateAppDirs())
		}
		return brew.FindDuplicates(ctx, a.duplicateAppDirs(), isAppStoreCopy)
	})
}

// TrashDuplicateApp moves an app copy to the Trash. It scans again and only
// moves a copy that the scan lists as an app next to a cask's own, so it can't
// be pointed at anything else.
func (a *App) TrashDuplicateApp(path string) error {
	groups, err := a.FindDuplicates()
	if err != nil {
		return err
	}
	for _, g := range groups {
		if g.Kind != brew.DupManualCopy {
			continue
		}
		for _, it := range g.Items {
			if it.Kind == "app" && it.Path == path {
				return security.TrashApp(path)
			}
		}
	}
	return fmt.Errorf("%s isn't one of the duplicate apps mead found", path)
}
