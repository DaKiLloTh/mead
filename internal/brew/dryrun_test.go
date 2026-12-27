package brew

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fakeBrewBin(t *testing.T) (marker string) {
	t.Helper()
	dir := t.TempDir()
	marker = filepath.Join(dir, "ran")
	path := filepath.Join(dir, "brew")
	if err := os.WriteFile(path, []byte("#!/bin/sh\necho \"$@\" >> '"+marker+"'\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	realPath, realErr := brewPath, brewPathErr
	t.Cleanup(func() { brewPath, brewPathErr = realPath, realErr })
	brewPath, brewPathErr = path, nil
	brewPathOnce.Do(func() {})
	return marker
}

func TestDryRunRunBrewSkipsChangingCommands(t *testing.T) {
	marker := fakeBrewBin(t)
	t.Setenv("MEAD_DRY_RUN", "1")
	out, err := RunBrew(context.Background(), "upgrade", "x")
	if err != nil || !strings.Contains(out, "dry run: would run brew upgrade x") {
		t.Errorf("out %q err %v", out, err)
	}
	if err := Update(context.Background()); err != nil {
		t.Error(err)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Error("brew ran")
	}
	if _, err := RunBrew(context.Background(), "list"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(marker); err != nil {
		t.Error("a read only command should run")
	}
}

func TestDryRunOffRunBrewRuns(t *testing.T) {
	marker := fakeBrewBin(t)
	t.Setenv("MEAD_DRY_RUN", "")
	if _, err := RunBrew(context.Background(), "upgrade", "x"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(marker); err != nil {
		t.Error("should run when dry run is off")
	}
}

func TestDryRunSkipsFileWrites(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	dir := t.TempDir()

	bf := filepath.Join(dir, "Brewfile")
	if err := WriteBrewfileAtomic(bf, "brew \"x\"\n"); err != nil {
		t.Fatal(err)
	}
	env := filepath.Join(dir, "brew.env")
	if err := replaceFile(env, "A=1\n"); err != nil {
		t.Fatal(err)
	}
	svc := filepath.Join(dir, "svc.env")
	if err := writeServiceEnv(svc, "A=1\n"); err != nil {
		t.Fatal(err)
	}
	for _, f := range []string{bf, env, svc} {
		if _, err := os.Stat(f); err == nil {
			t.Errorf("%s was written", f)
		}
	}

	// A file that exists is kept as it is, including by an empty text, which would remove it.
	if err := os.WriteFile(svc, []byte("B=2\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := writeServiceEnv(svc, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(svc); err != nil {
		t.Error("the service file was removed")
	}

	t.Setenv("MEAD_DRY_RUN", "")
	if err := WriteBrewfileAtomic(bf, "brew \"x\"\n"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(bf); err != nil {
		t.Error("with dry run off the file should be written")
	}
}
