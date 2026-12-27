package app

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"mead/internal/brew"
)

// BrewfileInfo is the Brewfile mead keeps up to date.
type BrewfileInfo struct {
	Path string `json:"path"`
	// Custom is true when the user picked the file, false for brew's default.
	Custom bool `json:"custom"`
	Exists bool `json:"exists"`
	// VulnsSupported is true when `brew vulns` can check a Brewfile.
	VulnsSupported bool `json:"vulnsSupported"`
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

// brewfilePath is the saved Brewfile, or the default one.
func (a *App) brewfilePath() string {
	if p := a.store.BrewfilePath(); p != "" {
		return p
	}
	home, _ := os.UserHomeDir()
	return brew.DefaultBrewfilePath(os.Getenv, home, fileExists)
}

// BrewfileInfo says which Brewfile mead keeps and whether it exists yet.
func (a *App) BrewfileInfo() BrewfileInfo {
	p := a.brewfilePath()
	info := BrewfileInfo{Path: p, Custom: a.store.BrewfilePath() != "", Exists: fileExists(p)}
	if out, err := brew.RunBrew(a.ctx, "help", "vulns"); err == nil {
		info.VulnsSupported = helpMentionsBrewfile(out)
	}
	return info
}

// helpMentionsBrewfile reports whether `brew help vulns` lists --brewfile.
func helpMentionsBrewfile(help string) bool { return strings.Contains(help, "--brewfile") }

// SetBrewfilePath chooses the Brewfile to keep. Blank goes back to the default.
func (a *App) SetBrewfilePath(path string) error {
	return a.store.SetBrewfilePath(strings.TrimSpace(path))
}

// readBrewfile reads the file, and treats a missing one as empty so the first
// add creates it.
func readBrewfile(path string) (string, error) {
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	return string(b), err
}

// BrewfileEntries lists what the kept Brewfile declares.
func (a *App) BrewfileEntries() ([]brew.BrewfileEntry, error) {
	text, err := readBrewfile(a.brewfilePath())
	if err != nil {
		return nil, err
	}
	return append([]brew.BrewfileEntry{}, brew.ParseBrewfile(text)...), nil
}

// BrewfileDiff compares the kept Brewfile with this Mac.
func (a *App) BrewfileDiff() (*brew.BrewfileDiff, error) {
	pkgs, err := brew.ListInstalled(a.ctx)
	if err != nil {
		return nil, err
	}
	taps, err := brew.Taps(a.ctx)
	if err != nil {
		return nil, err
	}
	names := make([]string, len(taps))
	for i, t := range taps {
		names[i] = t.Name
	}
	return diffBrewfileAt(a.brewfilePath(), pkgs, names)
}

func diffBrewfileAt(path string, pkgs []brew.BrewPackage, taps []string) (*brew.BrewfileDiff, error) {
	text, err := readBrewfile(path)
	if err != nil {
		return nil, err
	}
	d := brew.DiffBrewfile(brew.ParseBrewfile(text), pkgs, taps)
	d.Path, d.Exists = path, fileExists(path)
	return &d, nil
}

// brewfileEdit makes the read, edit and write of the Brewfile one step, so two
// quick edits can't each start from the old text and lose one of them.
var brewfileEdit sync.Mutex

// AddToBrewfile adds an installed package to the kept Brewfile, and its tap if
// it comes from one other than homebrew's own.
func (a *App) AddToBrewfile(name, tap string, isCask bool) error {
	return addToBrewfileAt(a.brewfilePath(), name, tap, isCask)
}

func addToBrewfileAt(path, name, tap string, isCask bool) error {
	// The Brewfile is Ruby, so a name from a caller is checked here, not
	// trusted because the interface only sends real packages.
	if err := brew.ValidName(name); err != nil || strings.Contains(name, "/") {
		return fmt.Errorf("%q isn't a package name", name)
	}
	if tap != "" {
		if err := brew.ValidTap(tap); err != nil {
			return err
		}
	}
	brewfileEdit.Lock()
	defer brewfileEdit.Unlock()
	text, err := readBrewfile(path)
	if err != nil {
		return err
	}
	entry, anyChange := name, false
	if tap != "" && tap != "homebrew/core" && tap != "homebrew/cask" {
		var changed bool
		if text, changed, err = brew.AddToBrewfile(text, "tap", tap); err != nil {
			return err
		}
		anyChange = anyChange || changed
		entry = tap + "/" + name
	}
	text, changed, err := brew.AddToBrewfile(text, brew.BrewfileKind(isCask), entry)
	if err != nil {
		return err
	}
	if !changed && !anyChange {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return brew.WriteBrewfileAtomic(path, text)
}

// RemoveFromBrewfile takes a package out of the kept Brewfile. It stays installed.
func (a *App) RemoveFromBrewfile(name string, isCask bool) error {
	return removeFromBrewfileAt(a.brewfilePath(), name, isCask)
}

func removeFromBrewfileAt(path, name string, isCask bool) error {
	return removeEntryAt(path, brew.BrewfileKind(isCask), name)
}

func removeEntryAt(path, kind, name string) error {
	brewfileEdit.Lock()
	defer brewfileEdit.Unlock()
	text, err := readBrewfile(path)
	if err != nil {
		return err
	}
	out, changed, err := brew.RemoveFromBrewfile(text, kind, name)
	if err != nil {
		return err
	}
	if !changed {
		return fmt.Errorf("%s isn't in %s", name, path)
	}
	return brew.WriteBrewfileAtomic(path, out)
}

// RemoveEntryFromBrewfile takes any entry, such as a tap, out of the kept Brewfile.
func (a *App) RemoveEntryFromBrewfile(kind, name string) error {
	return removeEntryAt(a.brewfilePath(), kind, name)
}

// BundleInstall installs what the kept Brewfile lists. The frontend asks
// first.
func (a *App) BundleInstall(upgrade bool) string {
	return a.jobs.Start("Install from Brewfile", brew.BundleInstallArgs(a.brewfilePath(), upgrade)...)
}

// BrewfileVulns checks the kept Brewfile's formulae with `brew vulns --brewfile`.
func (a *App) BrewfileVulns() string {
	return a.jobs.Start("Check Brewfile for vulnerabilities", brew.BrewfileVulnsArgs(a.brewfilePath())...)
}
