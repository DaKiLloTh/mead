package jobs

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A tool that records that it ran, so a test can tell it never did.
func ranMarkerTool(t *testing.T, name string) (path, marker string) {
	t.Helper()
	dir := t.TempDir()
	marker = filepath.Join(dir, "ran")
	path = filepath.Join(dir, name)
	script := "#!/bin/sh\necho \"$@\" >> '" + marker + "'\n"
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return path, marker
}

func ran(marker string) bool { _, err := os.Stat(marker); return err == nil }

func dryManager(t *testing.T) (*Manager, *recorder, string, string) {
	t.Helper()
	t.Setenv("MEAD_DRY_RUN", "1")
	brewPath, brewMarker := ranMarkerTool(t, "brew")
	masPath, masMarker := ranMarkerTool(t, "mas")
	rec := &recorder{}
	jm := NewManagerWithTools(
		func() (string, error) { return brewPath, nil },
		func() (string, error) { return masPath, nil },
		rec.emit)
	return jm, rec, brewMarker, masMarker
}

func TestDryRunStartSkipsChangingBrewCommands(t *testing.T) {
	for _, args := range [][]string{
		{"install", "wget"}, {"uninstall", "wget"}, {"upgrade", "--cask", "x"}, {"reinstall", "x"}, {"pin", "x"},
		{"unpin", "x"}, {"link", "x"}, {"unlink", "x"}, {"migrate", "x"}, {"tap", "a/b"}, {"untap", "a/b"},
		{"cleanup"}, {"autoremove"}, {"update"}, {"bundle", "install", "--file=x"}, {"services", "start", "x"},
		{"services", "stop", "x"}, {"services", "restart", "x"}, {"services", "kill", "x"},
	} {
		jm, rec, brewMarker, _ := dryManager(t)
		var onDone []bool
		jm.StartTracked("t", func(ok bool) { onDone = append(onDone, ok) }, args...)
		waitFor(t, "job done", func() bool { _, ok := rec.done(); return ok })
		if ran(brewMarker) {
			t.Errorf("brew %v actually ran", args)
		}
		want := "dry run: would run brew " + strings.Join(args, " ")
		if !rec.hasLine(want) {
			t.Errorf("brew %v: no line %q in %v", args, want, rec.outputs)
		}
		if d, _ := rec.done(); !d.Success {
			t.Errorf("brew %v: not reported as a success", args)
		}
		if len(onDone) != 1 || !onDone[0] {
			t.Errorf("brew %v: onDone = %v", args, onDone)
		}
	}
}

func TestDryRunStillRunsReadOnlyBrewCommands(t *testing.T) {
	jm, rec, brewMarker, _ := dryManager(t)
	jm.Start("t", "doctor")
	waitFor(t, "job done", func() bool { _, ok := rec.done(); return ok })
	if !ran(brewMarker) {
		t.Error("a read only command should still run")
	}
}

func TestDryRunOffRunsChangingCommands(t *testing.T) {
	jm, rec, brewMarker, _ := dryManager(t)
	t.Setenv("MEAD_DRY_RUN", "")
	jm.Start("t", "upgrade", "x")
	waitFor(t, "job done", func() bool { _, ok := rec.done(); return ok })
	if !ran(brewMarker) {
		t.Error("with dry run off the command should run")
	}
}

func TestDryRunStartMasSkipsChangingCommands(t *testing.T) {
	for _, args := range [][]string{{"install", "1"}, {"get", "1"}, {"upgrade"}, {"upgrade", "1"}, {"uninstall", "1"}} {
		jm, rec, _, masMarker := dryManager(t)
		jm.StartMas("t", args...)
		waitFor(t, "job done", func() bool { _, ok := rec.done(); return ok })
		if ran(masMarker) {
			t.Errorf("mas %v actually ran", args)
		}
		if !rec.hasLine("dry run: would run mas " + strings.Join(args, " ")) {
			t.Errorf("mas %v: output %v", args, rec.outputs)
		}
		if d, _ := rec.done(); !d.Success {
			t.Errorf("mas %v: not a success", args)
		}
	}
}

func TestDryRunSequenceSkipsEveryPhase(t *testing.T) {
	jm, rec, brewMarker, _ := dryManager(t)
	done := make(chan bool, 1)
	jm.StartSequence("t", func(ok bool) { done <- ok }, []string{"upgrade", "a"}, []string{"upgrade", "--cask", "b"})
	if !waitResult(t, done) {
		t.Error("a dry run sequence should succeed")
	}
	if ran(brewMarker) {
		t.Error("a phase actually ran")
	}
	if !rec.hasLine("dry run: would run brew upgrade a") || !rec.hasLine("dry run: would run brew upgrade --cask b") {
		t.Errorf("output %v", rec.outputs)
	}
}

func TestDryRunElevatedUninstallNeverRunsBrewOrAsksForAdmin(t *testing.T) {
	jm, _, brewMarker, _ := dryManager(t)
	osaPath, osaMarker := ranMarkerTool(t, "osascript")
	jm.osascriptPath = func() (string, error) { return osaPath, nil }
	done := make(chan bool, 1)
	jm.StartElevatedUninstall("t", func(ok bool) { done <- ok }, []string{"uninstall", "--cask", "x"})
	if !waitResult(t, done) {
		t.Error("should succeed")
	}
	if ran(brewMarker) || ran(osaMarker) {
		t.Error("brew or osascript ran")
	}
	// The elevated removal step on its own is a change too.
	if err := jm.runElevatedRemove("id", []string{"/Applications/x.app"}); err != nil {
		t.Error(err)
	}
	if ran(osaMarker) {
		t.Error("osascript ran")
	}
}
