package brew

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestVersionInstallArgs(t *testing.T) {
	got, err := VersionInstallArgs("jq", "1.7.1")
	if err != nil || !reflect.DeepEqual(got, []string{"version-install", "jq", "1.7.1"}) {
		t.Errorf("VersionInstallArgs = %v, %v", got, err)
	}
	for _, bad := range [][2]string{
		{"jq", ""}, {"jq", "-1"}, {"jq", "1 7"}, {"jq", "../x"}, {"jq", "1..2"},
		{"node@22", "22.1"}, {"--force", "1"}, {"", "1"},
	} {
		if _, err := VersionInstallArgs(bad[0], bad[1]); err == nil {
			t.Errorf("VersionInstallArgs(%q, %q) was allowed", bad[0], bad[1])
		}
	}
}

func TestCoreTapPath(t *testing.T) {
	if got := coreTapPath("/opt/homebrew"); got != "/opt/homebrew/Library/Taps/homebrew/homebrew-core" {
		t.Errorf("coreTapPath = %q", got)
	}
}

// fakeBrewRepository makes a brew that prints repo for `brew --repository`.
func fakeBrewRepository(t *testing.T, repo string) {
	dir := t.TempDir()
	script := filepath.Join(dir, "brew")
	if err := os.WriteFile(script, []byte("#!/bin/sh\necho "+repo+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	brewPath, brewPathErr = script, nil
	brewPathOnce.Do(func() {})
}

func TestCoreTapped(t *testing.T) {
	realPath, realErr := brewPath, brewPathErr
	t.Cleanup(func() { brewPath, brewPathErr = realPath, realErr })
	repo := t.TempDir()
	fakeBrewRepository(t, repo)
	if tapped, err := CoreTapped(context.Background()); err != nil || tapped {
		t.Errorf("before tapping: %v, %v", tapped, err)
	}
	if err := os.MkdirAll(coreTapPath(repo), 0o755); err != nil {
		t.Fatal(err)
	}
	if tapped, err := CoreTapped(context.Background()); err != nil || !tapped {
		t.Errorf("after tapping: %v, %v", tapped, err)
	}
}
