//go:build !darwin && !linux

package cleanup

import (
	"io/fs"
	"time"
)

// accessTime isn't known here, so nothing counts as used or unused.
func accessTime(fs.FileInfo) (time.Time, bool) { return time.Time{}, false }
