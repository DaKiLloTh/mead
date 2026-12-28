package app

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"mead/internal/jobs"
	"mead/internal/store"
)

type jobEvents struct {
	mu   sync.Mutex
	out  []string
	done []jobs.DoneEvent
	// titles are the titles of the jobs that started, in order.
	titles []string
}

func (e *jobEvents) emit(_ string, data ...any) {
	e.mu.Lock()
	defer e.mu.Unlock()
	switch v := data[0].(type) {
	case jobs.StartEvent:
		e.titles = append(e.titles, v.Title)
	case jobs.OutputEvent:
		e.out = append(e.out, v.Line)
	case jobs.DoneEvent:
		e.done = append(e.done, v)
	}
}

func (e *jobEvents) wait(t *testing.T, doneCount int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		e.mu.Lock()
		n := len(e.done)
		e.mu.Unlock()
		if n >= doneCount {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("jobs never finished")
}

func (e *jobEvents) joined() string {
	e.mu.Lock()
	defer e.mu.Unlock()
	return strings.Join(e.out, "\n")
}

// An App on the real job code with a brew and a mas that record being run.
func dryRunApp(t *testing.T) (*App, *jobEvents, string) {
	t.Helper()
	dir := t.TempDir()
	marker := filepath.Join(dir, "ran")
	tool := func(name string) string {
		p := filepath.Join(dir, name)
		if err := os.WriteFile(p, []byte("#!/bin/sh\necho "+name+" \"$@\" >> '"+marker+"'\n"), 0o755); err != nil {
			t.Fatal(err)
		}
		return p
	}
	brewBin, masBin := tool("brew"), tool("mas")
	ev := &jobEvents{}
	jm := jobs.NewManagerWithTools(
		func() (string, error) { return brewBin, nil },
		func() (string, error) { return masBin, nil },
		ev.emit)
	return &App{jobs: jm, store: store.NewInMemory()}, ev, marker
}

func TestDryRunUpgradeAndInstallRunNothing(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, ev, marker := dryRunApp(t)

	a.Upgrade("firefox", true)
	a.Install("wget", false)
	a.Uninstall("wget", false, false, false)
	a.Pin("wget", false)
	a.ServiceStart("postgresql@16")
	a.MasUpgrade("497799835")
	ev.wait(t, 6)

	if _, err := os.Stat(marker); err == nil {
		raw, _ := os.ReadFile(marker)
		t.Fatalf("something ran: %s", raw)
	}
	out := ev.joined()
	for _, want := range []string{
		"dry run: would run brew upgrade --cask firefox",
		"dry run: would run brew install wget",
		"dry run: would run brew uninstall wget",
		"dry run: would run brew pin wget",
		"dry run: would run brew services start postgresql@16",
		"dry run: would run mas upgrade 497799835",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("output lacks %q:\n%s", want, out)
		}
	}
	for _, d := range ev.done {
		if !d.Success {
			t.Errorf("a dry run job failed: %+v", d)
		}
	}
}

func TestWithoutDryRunTheToolsRun(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "")
	a, ev, marker := dryRunApp(t)
	a.Install("wget", false)
	ev.wait(t, 1)
	raw, err := os.ReadFile(marker)
	if err != nil || !strings.Contains(string(raw), "brew install wget") {
		t.Errorf("the install should have run: %q %v", raw, err)
	}
}

func TestDryRunExportsWriteNothing(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, _, _ := dryRunApp(t)
	dir := t.TempDir()
	real := askSavePath
	t.Cleanup(func() { askSavePath = real })
	askSavePath = func(string, string) (string, error) { return filepath.Join(dir, "out"), nil }
	if _, err := a.ExportUserDataToFile(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "out")); err == nil {
		t.Error("the export was written in a dry run")
	}
}

func TestDryRunRestartDoesNotRelaunch(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	real := startCommand
	t.Cleanup(func() { startCommand = real })
	called := false
	startCommand = func(string, ...string) error { called = true; return nil }
	a, _, _ := dryRunApp(t)
	if err := a.RestartApp(); err != nil || called {
		t.Errorf("err %v, relaunched %v", err, called)
	}
}
