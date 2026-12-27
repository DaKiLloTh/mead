package platform

import (
	"runtime"
	"testing"
)

func TestIsIntelMac(t *testing.T) {
	for _, tc := range []struct {
		name       string
		goos       string
		goarch     string
		translated bool
		want       bool
	}{
		{"Intel Mac", "darwin", "amd64", false, true},
		{"Apple Silicon", "darwin", "arm64", false, false},
		{"x86-64 build under Rosetta on Apple Silicon", "darwin", "amd64", true, false},
		{"Intel Linux", "linux", "amd64", false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := IsIntelMac(tc.goos, tc.goarch, tc.translated); got != tc.want {
				t.Errorf("IsIntelMac(%q, %q, %v) = %v, want %v", tc.goos, tc.goarch, tc.translated, got, tc.want)
			}
		})
	}
}

// Whatever this machine is, asking must not panic and must agree with the
// pure rule applied to it.
func TestRunningOnIntelMacMatchesRule(t *testing.T) {
	want := IsIntelMac(runtime.GOOS, runtime.GOARCH, processTranslated())
	if got := RunningOnIntelMac(); got != want {
		t.Errorf("RunningOnIntelMac() = %v, the rule says %v", got, want)
	}
}
