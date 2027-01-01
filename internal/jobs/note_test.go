package jobs

import (
	"slices"
	"testing"
)

// outputLines are the lines a recorder heard, in order.
func outputLines(rec *recorder) []string {
	rec.mu.Lock()
	defer rec.mu.Unlock()
	var lines []string
	for _, o := range rec.outputs {
		lines = append(lines, o.Line)
	}
	return lines
}

func TestANoteIsPrintedBeforeTheJobRuns(t *testing.T) {
	jm, rec, _, _ := dryManager(t)
	jm.StartTrackedNoted("Upgrade firefox", func() []string { return []string{"Heads up: Firefox is still open."} }, nil, "upgrade", "--cask", "firefox")
	waitFor(t, "job done", func() bool { _, ok := rec.done(); return ok })
	got := outputLines(rec)
	if len(got) != 2 || got[0] != "Heads up: Firefox is still open." || got[1] != "dry run: would run brew upgrade --cask firefox" {
		t.Errorf("lines = %v", got)
	}
}

func TestANoteWithNothingToSayPrintsNothing(t *testing.T) {
	for name, note := range map[string]func() []string{"nil": nil, "empty": func() []string { return nil }} {
		jm, rec, _, _ := dryManager(t)
		jm.StartTrackedNoted("Upgrade x", note, nil, "upgrade", "x")
		waitFor(t, name+" done", func() bool { _, ok := rec.done(); return ok })
		if got := outputLines(rec); len(got) != 1 {
			t.Errorf("%s: lines = %v", name, got)
		}
	}
}

func TestUpgradeAllPrintsItsNoteFirst(t *testing.T) {
	jm, rec, _, _ := dryManager(t)
	jm.StartUpgradeAllNoted("Upgrade all", func() []string { return []string{"Heads up"} }, nil, []string{"upgrade", "--cask"})
	waitFor(t, "job done", func() bool { _, ok := rec.done(); return ok })
	if got := outputLines(rec); !slices.Equal(got[:1], []string{"Heads up"}) {
		t.Errorf("lines = %v", got)
	}
}
