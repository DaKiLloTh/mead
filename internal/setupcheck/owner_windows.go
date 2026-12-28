//go:build windows

package setupcheck

import "io/fs"

// writableBy: Windows has no owner and mode to read here, so nothing is flagged.
func writableBy(fs.FileInfo, int, []int) bool { return true }
