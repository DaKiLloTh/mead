//go:build darwin

package platform

import "golang.org/x/sys/unix"

// processTranslated reports whether Rosetta 2 is running this process. The
// sysctl is 1 under Rosetta, 0 for a native process, and missing on Intel.
func processTranslated() bool {
	v, err := unix.SysctlUint32("sysctl.proc_translated")
	return err == nil && v == 1
}
