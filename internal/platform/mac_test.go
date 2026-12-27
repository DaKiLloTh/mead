package platform

import "testing"

func TestParseMac(t *testing.T) {
	for _, tc := range []struct {
		name       string
		goos       string
		goarch     string
		translated bool
		version    string
		want       Mac
	}{
		{"Intel Sonoma", "darwin", "amd64", false, "14.7.1", Mac{"x86_64", 14, "14.7.1"}},
		{"Apple Silicon Tahoe", "darwin", "arm64", false, "26.2", Mac{"arm64", 26, "26.2"}},
		{"Rosetta is Apple Silicon", "darwin", "amd64", true, "15.0", Mac{"arm64", 15, "15.0"}},
		{"unknown version", "darwin", "arm64", false, "", Mac{"arm64", 0, ""}},
		{"not a number", "darwin", "arm64", false, "x.y", Mac{"arm64", 0, "x.y"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := ParseMac(tc.goos, tc.goarch, tc.translated, tc.version); got != tc.want {
				t.Errorf("ParseMac = %+v, want %+v", got, tc.want)
			}
		})
	}
}

func TestCurrentMacAgreesWithTheRule(t *testing.T) {
	m := CurrentMac()
	if m.Arch != "arm64" && m.Arch != "x86_64" {
		t.Errorf("Arch = %q", m.Arch)
	}
	if got := m.Arch == "x86_64"; got != RunningOnIntelMac() {
		t.Errorf("arch %q disagrees with RunningOnIntelMac", m.Arch)
	}
}
