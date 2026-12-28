//go:build !windows

package setupcheck

import (
	"io/fs"
	"slices"
	"syscall"
)

// writableBy reports whether a user with this uid and groups can write to a
// folder, from its owner and mode. Root can write anywhere.
func writableBy(st fs.FileInfo, uid int, gids []int) bool {
	if uid == 0 {
		return true
	}
	sys, ok := st.Sys().(*syscall.Stat_t)
	if !ok {
		return true
	}
	mode := st.Mode().Perm()
	switch {
	case int(sys.Uid) == uid:
		return mode&0o200 != 0
	case slices.Contains(gids, int(sys.Gid)):
		return mode&0o020 != 0
	}
	return mode&0o002 != 0
}
