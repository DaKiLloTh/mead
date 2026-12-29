package brew

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// Homebrew keeps a cask's record in Caskroom/<token>. For an app cask that is
// a .metadata folder (a copy of the cask, its install receipt and config) and
// one folder per version. Homebrew moves the app out of the version folder
// into /Applications and leaves a symlink to it behind, so a version folder
// holds nothing but symlinks. A cask that installs a .pkg, a font, a binary or
// anything else keeps real files in the version folder, and those are not a
// record: removing them loses something.

// CaskEntryBlocker says why the Caskroom folder of a cask can't be removed as
// a record: the path of the first real file in it that isn't metadata,
// relative to the cask's folder. It is empty when the folder holds only
// .metadata and symlinks. It never follows a symlink.
func CaskEntryBlocker(caskroom, name string) (string, error) {
	if err := ValidName(name); err != nil {
		return "", err
	}
	dir := filepath.Join(caskroom, name)
	info, err := os.Lstat(dir)
	if err != nil {
		return "", err
	}
	if !info.IsDir() {
		// A symlink here could lead anywhere, so it is never removed.
		return name, nil
	}
	blocker := ""
	walk := func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if path == dir {
			return nil
		}
		rel, _ := filepath.Rel(dir, path)
		top := strings.SplitN(rel, string(filepath.Separator), 2)[0]
		switch {
		case d.Type()&fs.ModeSymlink != 0:
			// Only the link goes, never what it points at.
		case d.IsDir():
		case top == ".metadata" && d.Type().IsRegular():
		default:
			blocker = rel
			return fs.SkipAll
		}
		return nil
	}
	if err := filepath.WalkDir(dir, walk); err != nil {
		return "", err
	}
	return blocker, nil
}

// RemoveCaskEntry deletes Caskroom/<name> and nothing else: not the app, not
// anything a symlink in it points at, and not through brew, so the cask's
// uninstall steps don't run. It refuses a folder that holds a real file.
func RemoveCaskEntry(caskroom, name string) error {
	blocker, err := CaskEntryBlocker(caskroom, name)
	if err != nil {
		return err
	}
	if blocker != "" {
		return fmt.Errorf("%s holds %s, which is more than Homebrew's record, so mead leaves it", name, blocker)
	}
	if filepath.Dir(filepath.Join(caskroom, name)) != filepath.Clean(caskroom) {
		return errors.New("not a cask folder")
	}
	// RemoveAll unlinks a symlink and doesn't follow it.
	return os.RemoveAll(filepath.Join(caskroom, name))
}
