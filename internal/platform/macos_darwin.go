//go:build darwin

package platform

import "golang.org/x/sys/unix"

// macOSVersion is the version of macOS this Mac runs, such as "15.2".
func macOSVersion() string {
	v, _ := unix.Sysctl("kern.osproductversion")
	return v
}
