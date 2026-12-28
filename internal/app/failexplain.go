package app

import (
	"syscall"

	"mead/internal/failexplain"
)

// diskFree is how many bytes a user can still write on the disk that holds
// Homebrew's cache and the home folder, or zero if it can't be read. A field
// on the package so tests can set it.
var diskFree = func() int64 {
	var st syscall.Statfs_t
	if err := syscall.Statfs("/", &st); err != nil {
		return 0
	}
	return int64(uint64(st.Bavail) * uint64(st.Bsize))
}

// ExplainJob says in plain words what went wrong with a failed job, from what
// it printed, or returns nil when the job didn't fail or the failure isn't one
// mead knows. It only reads: nothing it suggests runs by itself.
func (a *App) ExplainJob(id string) *failexplain.Explanation {
	e, ok := a.jobs.Log().Entry(id)
	if !ok {
		return nil
	}
	return a.withDiskSpace(e.Explanation)
}

// withDiskSpace adds the free space to a disk full explanation.
func (a *App) withDiskSpace(x *failexplain.Explanation) *failexplain.Explanation {
	if x == nil || x.Kind != failexplain.DiskFull {
		return x
	}
	c := *x
	c.FreeBytes = diskFree()
	return &c
}
