//go:build !windows

package trytool

import (
	"strconv"
	"syscall"
)

// signal0 returns an error once process pid is gone.
func signal0(pid string) error {
	n, err := strconv.Atoi(pid)
	if err != nil {
		return err
	}
	return syscall.Kill(n, 0)
}
