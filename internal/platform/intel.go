package platform

import "runtime"

// IsIntelMac reports whether this is real Intel Mac hardware. translated is
// true when the process is an x86-64 program being run by Rosetta 2, which
// only happens on Apple Silicon: such a Mac is not an Intel Mac, whatever
// architecture the program was built for.
func IsIntelMac(goos, goarch string, translated bool) bool {
	return goos == "darwin" && goarch == "amd64" && !translated
}

// RunningOnIntelMac is IsIntelMac for the machine mead is running on.
func RunningOnIntelMac() bool {
	return IsIntelMac(runtime.GOOS, runtime.GOARCH, processTranslated())
}

// UnderRosetta reports whether this process is an Intel program that Rosetta 2
// is running on an Apple Silicon Mac.
func UnderRosetta() bool { return processTranslated() }
