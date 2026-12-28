package dryrun_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// Outside go test, only the server build honours MEAD_DRY_RUN. This builds a
// tiny program against the package the way a release build (no tags) and the
// server build (tag server) would, and runs it with the variable set.
func TestOnlyTheServerBuildHonoursTheVariable(t *testing.T) {
	if testing.Short() {
		t.Skip("builds two programs")
	}
	dir := t.TempDir()
	for _, tc := range []struct {
		name string
		tags []string
		want string
	}{
		{"release build ignores it", nil, "false"},
		{"server build honours it", []string{"-tags", "server"}, "true"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			bin := filepath.Join(dir, strings.ReplaceAll(tc.name, " ", "-"))
			args := append([]string{"build"}, tc.tags...)
			args = append(args, "-o", bin, "./internal/dryrun/testdata/probe")
			build := exec.Command("go", args...)
			build.Dir = "../.."
			if out, err := build.CombinedOutput(); err != nil {
				t.Fatalf("build: %v\n%s", err, out)
			}
			run := exec.Command(bin)
			run.Env = append(os.Environ(), "MEAD_DRY_RUN=1")
			out, err := run.Output()
			if err != nil {
				t.Fatal(err)
			}
			if string(out) != tc.want {
				t.Errorf("Enabled() = %s, want %s", out, tc.want)
			}
		})
	}
}

// MEAD_INTEL_PREFIX ends up in a command the user copies, so a release build
// ignores it and only the server build honours it.
func TestOnlyTheServerBuildHonoursTheIntelPrefix(t *testing.T) {
	if testing.Short() {
		t.Skip("builds two programs")
	}
	dir := t.TempDir()
	for _, tc := range []struct {
		name string
		tags []string
		want string
	}{
		{"release", nil, "/usr/local"},
		{"server", []string{"-tags", "server"}, "/tmp/fake-intel"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			bin := filepath.Join(dir, tc.name)
			args := append([]string{"build"}, tc.tags...)
			args = append(args, "-o", bin, "./internal/dryrun/testdata/probearm")
			build := exec.Command("go", args...)
			build.Dir = "../.."
			if out, err := build.CombinedOutput(); err != nil {
				t.Fatalf("build: %v\n%s", err, out)
			}
			run := exec.Command(bin)
			run.Env = append(os.Environ(), "MEAD_INTEL_PREFIX=/tmp/fake-intel")
			out, err := run.Output()
			if err != nil {
				t.Fatal(err)
			}
			if string(out) != tc.want {
				t.Errorf("DefaultPrefix() = %s, want %s", out, tc.want)
			}
		})
	}
}
