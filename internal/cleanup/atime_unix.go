//go:build darwin || linux

package cleanup

import (
	"io/fs"
	"syscall"
	"time"
)

// accessTime is when a file was last read, as the file system recorded it.
func accessTime(info fs.FileInfo) (time.Time, bool) {
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return time.Time{}, false
	}
	return time.Unix(atimeSec(st), atimeNsec(st)), true
}
