//go:build linux

package security

import "path/filepath"

// revealCommand opens path's folder. xdg-open can't select a file, and
// given a file it would open that file in an editor, so a file opens the
// folder it's in.
func revealCommand(path string, isDir bool) (string, []string) {
	if !isDir {
		path = filepath.Dir(path)
	}
	return "xdg-open", []string{path}
}
