package platform

import (
	"runtime"
	"strconv"
	"strings"
)

// Mac is the hardware and system a package has to be built for.
type Mac struct {
	// Arch is "arm64" for Apple Silicon (a Mac running mead through Rosetta
	// 2 included) and "x86_64" for Intel.
	Arch string
	// Major is the major version of macOS: 13 for Ventura, 26 for Tahoe. It
	// is 0 when it isn't known.
	Major int
	// Version is the full version, such as "15.2".
	Version string
}

// ParseMac builds a Mac from what the system reports.
func ParseMac(goos, goarch string, translated bool, version string) Mac {
	arch := "arm64"
	if IsIntelMac(goos, goarch, translated) {
		arch = "x86_64"
	}
	major, _, _ := strings.Cut(version, ".")
	n, _ := strconv.Atoi(major)
	return Mac{Arch: arch, Major: n, Version: version}
}

// CurrentMac is the Mac mead is running on.
func CurrentMac() Mac {
	return ParseMac(runtime.GOOS, runtime.GOARCH, processTranslated(), macOSVersion())
}
