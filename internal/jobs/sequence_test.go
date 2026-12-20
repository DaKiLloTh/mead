package jobs

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"mead/internal/brew"
)

// A fake brew that logs its arguments, fails for "bad", and hangs for "slow".
const fakeSequenceBrew = `#!/bin/sh
echo "$@" >> "$(dirname "$0")/calls"
case "$2" in
bad) exit 3 ;;
slow) echo waiting; exec sleep 30 ;;
esac
`

func newSequenceManager(t *testing.T) (*Manager, *recorder, func() string) {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "brew")
	if err := os.WriteFile(path, []byte(fakeSequenceBrew), 0o755); err != nil {
		t.Fatal(err)
	}
	rec := &recorder{}
	jm := NewManager()
	jm.emit = rec.emit
	jm.brewPath = func() (string, error) { return path, nil }
	return jm, rec, func() string {
		out, _ := os.ReadFile(filepath.Join(dir, "calls"))
		return strings.TrimSpace(string(out))
	}
}

func waitResult(t *testing.T, done <-chan bool) bool {
	t.Helper()
	select {
	case ok := <-done:
		return ok
	case <-time.After(10 * time.Second):
		t.Fatal("job never finished")
		return false
	}
}

func TestStartSequence(t *testing.T) {
	for name, tc := range map[string]struct {
		cmds   [][]string
		wantOK bool
		calls  string
	}{
		"all succeed":                 {[][]string{{"upgrade", "a"}, {"upgrade", "b"}}, true, "upgrade a\nupgrade b"},
		"a failure doesn't stop rest": {[][]string{{"upgrade", "bad"}, {"upgrade", "b"}}, false, "upgrade bad\nupgrade b"},
	} {
		t.Run(name, func(t *testing.T) {
			jm, rec, calls := newSequenceManager(t)
			done := make(chan bool, 1)
			jm.StartSequence("Upgrade", func(ok bool) { done <- ok }, tc.cmds...)
			if ok := waitResult(t, done); ok != tc.wantOK {
				t.Errorf("success = %v, want %v", ok, tc.wantOK)
			}
			if got := calls(); got != tc.calls {
				t.Errorf("brew calls = %q, want %q", got, tc.calls)
			}
			// The done event follows onDone.
			starts, dones := rec.events()
			for deadline := time.Now().Add(10 * time.Second); len(dones) == 0 && time.Now().Before(deadline); {
				time.Sleep(time.Millisecond)
				starts, dones = rec.events()
			}
			if len(starts) != 1 || len(dones) != 1 || dones[0].Success != tc.wantOK {
				t.Errorf("want one job, got starts %v, dones %v", starts, dones)
			}
		})
	}
}

func TestStartSequenceCancelStopsTheRest(t *testing.T) {
	jm, rec, calls := newSequenceManager(t)
	done := make(chan bool, 1)
	id := jm.StartSequence("Upgrade", func(ok bool) { done <- ok }, []string{"upgrade", "slow"}, []string{"upgrade", "b"})
	for deadline := time.Now().Add(10 * time.Second); !rec.hasLine("waiting"); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("first command never started")
		}
	}
	if !jm.Cancel(id) {
		t.Fatal("nothing to cancel")
	}
	if waitResult(t, done) {
		t.Error("a cancelled job succeeded")
	}
	if got := calls(); got != "upgrade slow" {
		t.Errorf("brew calls = %q, want only the first", got)
	}
}

func TestStartSequenceWithoutBrew(t *testing.T) {
	jm, _, _ := newSequenceManager(t)
	jm.brewPath = func() (string, error) { return "", errors.New("no brew") }
	done := make(chan bool, 1)
	jm.StartSequence("Upgrade", func(ok bool) { done <- ok }, []string{"upgrade"})
	if waitResult(t, done) {
		t.Error("succeeded without brew")
	}
}

// Every way of starting a brew job has to go through brewPath, or a test would
// run the real brew.
func TestJobsUseTheGivenBrew(t *testing.T) {
	for name, start := range map[string]func(*Manager) string{
		"Start":               func(jm *Manager) string { return jm.Start("x", "upgrade", "a") },
		"StartLenient":        func(jm *Manager) string { return jm.StartLenient("x", "upgrade", "a") },
		"StartTracked":        func(jm *Manager) string { return jm.StartTracked("x", nil, "upgrade", "a") },
		"StartWithEnv":        func(jm *Manager) string { return jm.StartWithEnv("x", brew.Env(), "upgrade", "a") },
		"StartTrackedWithEnv": func(jm *Manager) string { return jm.StartTrackedWithEnv("x", brew.Env(), nil, "upgrade", "a") },
		"StartQuietWithEnv":   func(jm *Manager) string { return jm.StartQuietWithEnv("x", brew.Env(), "upgrade", "a") },
	} {
		t.Run(name, func(t *testing.T) {
			jm, _, calls := newSequenceManager(t)
			done := make(chan bool, 1)
			jm.emit = func(event string, data ...any) {
				if event == eventJobDone {
					done <- data[0].(DoneEvent).Success
				}
			}
			start(jm)
			if !waitResult(t, done) {
				t.Error("the job failed")
			}
			if got := calls(); got != "upgrade a" {
				t.Errorf("the fake brew was called with %q", got)
			}
		})
	}
}

// The frontend reloads history when a job finishes, so the job's own entry has
// to be recorded by then.
func TestOnDoneRunsBeforeTheDoneEvent(t *testing.T) {
	for name, start := range map[string]func(*Manager, func(bool)){
		"success":  func(jm *Manager, f func(bool)) { jm.StartTracked("Upgrade", f, "upgrade", "a") },
		"failure":  func(jm *Manager, f func(bool)) { jm.StartTracked("Upgrade", f, "upgrade", "bad") },
		"sequence": func(jm *Manager, f func(bool)) { jm.StartSequence("Upgrade", f, []string{"upgrade", "a"}) },
		"no brew": func(jm *Manager, f func(bool)) {
			jm.brewPath = func() (string, error) { return "", errors.New("no brew") }
			jm.StartSequence("Upgrade", f, []string{"upgrade", "a"})
		},
	} {
		t.Run(name, func(t *testing.T) {
			jm, _, _ := newSequenceManager(t)
			order := make(chan string, 2)
			jm.emit = func(event string, _ ...any) {
				if event == eventJobDone {
					order <- "event"
				}
			}
			start(jm, func(bool) { order <- "onDone" })
			for _, want := range []string{"onDone", "event"} {
				select {
				case got := <-order:
					if got != want {
						t.Fatalf("got %s, want %s", got, want)
					}
				case <-time.After(10 * time.Second):
					t.Fatalf("no %s", want)
				}
			}
		})
	}
}
