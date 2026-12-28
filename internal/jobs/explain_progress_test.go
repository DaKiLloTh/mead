package jobs

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"mead/internal/failexplain"
)

// A manager whose events feed a Log, like the app's, and are also kept.
type logged struct {
	*Manager
	mu       sync.Mutex
	progress []ProgressEvent
	done     map[string]DoneEvent
}

func newLogged(t *testing.T, brewScript string) *logged {
	t.Helper()
	dir := t.TempDir()
	brew := filepath.Join(dir, "brew")
	if err := os.WriteFile(brew, []byte(brewScript), 0o755); err != nil {
		t.Fatal(err)
	}
	l := &logged{done: map[string]DoneEvent{}}
	var jm *Manager
	jm = NewManagerWithTools(
		func() (string, error) { return brew, nil },
		func() (string, error) { return "", os.ErrNotExist },
		func(name string, data ...any) {
			jm.Log().Record(name, data...)
			l.mu.Lock()
			defer l.mu.Unlock()
			switch v := data[0].(type) {
			case ProgressEvent:
				l.progress = append(l.progress, v)
			case DoneEvent:
				l.done[v.ID] = v
			}
		})
	l.Manager = jm
	return l
}

func (l *logged) wait(t *testing.T, id string) DoneEvent {
	t.Helper()
	waitFor(t, "job "+id+" done", func() bool { l.mu.Lock(); defer l.mu.Unlock(); _, ok := l.done[id]; return ok })
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.done[id]
}

func fixtureScript(t *testing.T, fixture string, exit string) string {
	t.Helper()
	abs, err := filepath.Abs(filepath.Join("testdata", fixture))
	if err != nil {
		t.Fatal(err)
	}
	return "#!/bin/sh\ncat '" + abs + "'\nexit " + exit + "\n"
}

func TestJobEmitsProgressWhileItRuns(t *testing.T) {
	l := newLogged(t, fixtureScript(t, "upgrade_all.txt", "0"))
	id := l.Start("Upgrade all", "upgrade")
	if !l.wait(t, id).Success {
		t.Fatal("failed")
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if len(l.progress) < 5 {
		t.Fatalf("only %d progress events", len(l.progress))
	}
	last := l.progress[len(l.progress)-1]
	if last.ID != id || last.Index != 3 || last.Total != 3 || last.Package != "ripgrep" {
		t.Errorf("last = %+v", last)
	}
	for i := 1; i < len(l.progress); i++ {
		if l.progress[i].Progress == l.progress[i-1].Progress {
			t.Errorf("event %d repeats the one before it", i)
		}
	}
	// A finished job has no progress left, and no explanation.
	e, _ := l.Log().Entry(id)
	if e.Progress != nil || e.Explanation != nil || e.Status != "succeeded" {
		t.Errorf("entry %+v", e)
	}
}

func TestLogShowsProgressOfARunningJobOnly(t *testing.T) {
	l := NewLog()
	l.Record(eventJobStart, StartEvent{ID: "a", Title: "Upgrade"})
	l.Record(eventJobProgress, ProgressEvent{ID: "a", Progress: Progress{Step: "pouring", Package: "fd", Percent: -1}})
	got := l.Recent(1)[0]
	if got.Progress == nil || got.Progress.Step != "pouring" {
		t.Fatalf("running entry %+v", got)
	}
	got.Progress.Step = "changed"
	if l.Recent(1)[0].Progress.Step != "pouring" {
		t.Error("Recent shares the progress with the log")
	}
	l.Record(eventJobDone, DoneEvent{ID: "a", Success: true})
	l.Record(eventJobProgress, ProgressEvent{ID: "a", Progress: Progress{Step: "late"}})
	if l.Recent(1)[0].Progress != nil {
		t.Error("a finished job kept its progress")
	}
}

func TestFailedJobGetsAnExplanation(t *testing.T) {
	l := newLogged(t, fixtureScript(t, "../../failexplain/testdata/offline.txt", "1"))
	id := l.Start("Install ripgrep", "install", "ripgrep")
	if l.wait(t, id).Success {
		t.Fatal("should fail")
	}
	e, _ := l.Log().Entry(id)
	if e.Status != "failed" || e.Explanation == nil || e.Explanation.Kind != failexplain.Offline {
		t.Fatalf("entry %+v", e)
	}
}

func TestUnknownFailureHasNoExplanation(t *testing.T) {
	l := newLogged(t, "#!/bin/sh\necho 'Error: something new'\nexit 1\n")
	id := l.Start("Install x", "install", "x")
	l.wait(t, id)
	if e, _ := l.Log().Entry(id); e.Status != "failed" || e.Explanation != nil {
		t.Errorf("entry %+v", e)
	}
}

// A job the user stops is not explained, even when what it printed so far
// looks like a failure (#520).
func TestStoppedJobIsNotExplained(t *testing.T) {
	l := newLogged(t, "#!/bin/sh\ncat '"+mustAbs(t, "../../failexplain/testdata/offline.txt")+"'\nsleep 30\n")
	id := l.Start("Install ripgrep", "install", "ripgrep")
	waitFor(t, "output", func() bool { e, _ := l.Log().Entry(id); return len(e.Output) >= 5 })
	l.Cancel(id)
	l.wait(t, id)
	if e, _ := l.Log().Entry(id); e.Explanation != nil {
		t.Errorf("explained a stopped job: %+v", e.Explanation)
	}

	log := NewLog()
	log.Record(eventJobStart, StartEvent{ID: "q", Title: "Install"})
	log.Record(eventJobOutput, OutputEvent{ID: "q", Line: "No space left on device"})
	log.Record(eventJobDone, DoneEvent{ID: "q", Cancelled: true, ExitCode: -1})
	if e, _ := log.Entry("q"); e.Status != "cancelled" || e.Explanation != nil {
		t.Errorf("cancelled entry %+v", e)
	}
	if _, ok := log.Entry("missing"); ok {
		t.Error("found a job that never ran")
	}
}

func mustAbs(t *testing.T, p string) string {
	t.Helper()
	abs, err := filepath.Abs(filepath.Join("testdata", p))
	if err != nil {
		t.Fatal(err)
	}
	return abs
}

func writeScript(t *testing.T, content string) {
	t.Helper()
	p := filepath.Join(t.TempDir(), "script.txt")
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv("MEAD_DRY_RUN_SCRIPT", p)
}

func TestDryRunScriptPlaysOutputAndFails(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	writeScript(t, "==> Upgrading 2 outdated packages:\n==> Upgrading fd\n==> Pouring fd--1.tar.gz\nError: No space left on device\n#exit 1\n")
	l := newLogged(t, "#!/bin/sh\ntouch \"$(dirname \"$0\")/ran\"\n")
	id := l.Start("Upgrade fd", "upgrade", "fd")
	d := l.wait(t, id)
	if d.Success || d.ExitCode != 1 {
		t.Errorf("done %+v", d)
	}
	e, _ := l.Log().Entry(id)
	if len(e.Output) != 4 || e.Explanation == nil || e.Explanation.Kind != failexplain.DiskFull {
		t.Errorf("entry %+v", e)
	}
	if len(l.progress) == 0 {
		t.Error("no progress from the script's lines")
	}
}

func TestDryRunScriptSucceedsWithoutExitLineAndHolds(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	t.Setenv("MEAD_DRY_RUN_HOLD_MS", "200")
	writeScript(t, "==> Upgrading fd\n==> Pouring fd--1.tar.gz\n")
	l := newLogged(t, "#!/bin/sh\nexit 1\n")
	start := time.Now()
	id := l.Start("Upgrade fd", "upgrade", "fd")
	if d := l.wait(t, id); !d.Success {
		t.Errorf("done %+v", d)
	}
	if time.Since(start) < 150*time.Millisecond {
		t.Error("the script did not take the hold time")
	}
}

func TestDryRunScriptCanBeCancelled(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	t.Setenv("MEAD_DRY_RUN_HOLD_MS", "5000")
	writeScript(t, "==> Upgrading fd\nError: No space left on device\n#exit 1\n")
	l := newLogged(t, "#!/bin/sh\nexit 1\n")
	id := l.Start("Upgrade fd", "upgrade", "fd")
	waitFor(t, "first line", func() bool { e, _ := l.Log().Entry(id); return len(e.Output) >= 1 })
	if !l.Cancel(id) {
		t.Fatal("cancel refused")
	}
	l.wait(t, id)
	if e, _ := l.Log().Entry(id); e.Explanation != nil {
		t.Errorf("explained a cancelled script: %+v", e.Explanation)
	}
}

func TestDryRunScriptNeedsDryRunOn(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "")
	writeScript(t, "==> would be played\n")
	l := newLogged(t, "#!/bin/sh\necho real\n")
	id := l.Start("Upgrade fd", "upgrade", "fd")
	l.wait(t, id)
	e, _ := l.Log().Entry(id)
	if strings.Join(e.Output, "") != "real" {
		t.Errorf("output %v", e.Output)
	}
}
