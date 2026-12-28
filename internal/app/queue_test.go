package app

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"mead/internal/jobs"
	"mead/internal/mcpserver"
	"mead/internal/store"
)

// A brew that holds a lock file while a changing command runs and logs
// OVERLAP, failing, if another changing command starts meanwhile. The test
// lets each command finish by creating go-NAME.
const lockBrew = `#!/bin/sh
D="$(dirname "$0")"
case "$1" in info|search|outdated) echo "read $1 $2" >> "$D/log"; exit 0;; esac
name="$(echo "$@" | awk '{print $NF}')"
if ! mkdir "$D/lock" 2>/dev/null; then echo "OVERLAP $*" >> "$D/log"; echo "Error: lock held" >&2; exit 1; fi
echo "start $*" >> "$D/log"
n=0
while [ ! -e "$D/go-$name" ] && [ $n -lt 500 ]; do sleep 0.01; n=$((n+1)); done
echo "end $*" >> "$D/log"
rmdir "$D/lock"
`

type queueApp struct {
	*App
	dir  string
	mu   sync.Mutex
	evs  []any
	done map[string]jobs.DoneEvent
}

func newQueueApp(t *testing.T) *queueApp {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "brew"), []byte(lockBrew), 0o755); err != nil {
		t.Fatal(err)
	}
	q := &queueApp{dir: dir, done: map[string]jobs.DoneEvent{}}
	var jm *jobs.Manager
	jm = jobs.NewManagerWithTools(
		func() (string, error) { return filepath.Join(dir, "brew"), nil },
		func() (string, error) { return "", os.ErrNotExist },
		func(name string, data ...any) {
			jm.Log().Record(name, data...)
			q.mu.Lock()
			defer q.mu.Unlock()
			q.evs = append(q.evs, data[0])
			if d, ok := data[0].(jobs.DoneEvent); ok {
				q.done[d.ID] = d
			}
		})
	q.App = &App{jobs: jm, store: store.NewInMemory()}
	jm.OnDropped(q.App.recordDropped)
	t.Cleanup(func() {
		for _, n := range []string{"a", "b", "c"} {
			_ = os.WriteFile(filepath.Join(dir, "go-"+n), nil, 0o644)
		}
	})
	return q
}

func (q *queueApp) finish(t *testing.T, name string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(q.dir, "go-"+name), nil, 0o644); err != nil {
		t.Fatal(err)
	}
}

func (q *queueApp) waitDone(t *testing.T, id string) jobs.DoneEvent {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
		q.mu.Lock()
		d, ok := q.done[id]
		q.mu.Unlock()
		if ok {
			return d
		}
	}
	t.Fatalf("job %s never finished", id)
	return jobs.DoneEvent{}
}

func (q *queueApp) log() string {
	b, _ := os.ReadFile(filepath.Join(q.dir, "log"))
	return string(b)
}

func (q *queueApp) waitLog(t *testing.T, want string) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); time.Now().Before(end); time.Sleep(10 * time.Millisecond) {
		if strings.Contains(q.log(), want) {
			return
		}
	}
	t.Fatalf("log never had %q: %q", want, q.log())
}

func TestThreeInstallsFromTheAppRunOneAtATime(t *testing.T) {
	q := newQueueApp(t)
	ids := []string{q.Install("a", false), q.Install("b", false), q.Install("c", false)}
	q.waitLog(t, "start install a")

	// The assistant's job_log says who is ahead.
	res := q.assistantJobLog(mcpserver.ChangeRequest{Action: mcpserver.JobLog, Count: 5})
	byTitle := map[string]mcpserver.JobRecord{}
	for _, j := range res.Jobs {
		byTitle[j.Title] = j
	}
	if j := byTitle["Install a"]; j.Status != "running" || j.Position != 0 {
		t.Errorf("a: %+v", j)
	}
	if j := byTitle["Install c"]; j.Status != "queued" || j.Position != 2 || j.WaitingFor != "Install a" || j.Queued == "" {
		t.Errorf("c: %+v", j)
	}

	// Reading Homebrew isn't held up, and moving c to the front works.
	if !q.RunJobNext(ids[2]) {
		t.Error("RunJobNext found no job")
	}
	if !q.CancelJob(ids[1]) {
		t.Error("cancelling a queued job")
	}
	for _, n := range []string{"a", "c"} {
		q.finish(t, n)
	}
	for _, id := range []string{ids[0], ids[2]} {
		if d := q.waitDone(t, id); !d.Success {
			t.Errorf("%s: %+v", id, d)
		}
	}
	if d := q.waitDone(t, ids[1]); d.Success {
		t.Errorf("cancelled: %+v", d)
	}
	log := q.log()
	if strings.Contains(log, "OVERLAP") || strings.Contains(log, "start install b") {
		t.Errorf("log: %s", log)
	}
	if strings.Index(log, "start install c") < strings.Index(log, "end install a") {
		t.Errorf("c started before a ended: %s", log)
	}
	// Only the two that ran are in History.
	hist := q.store.Snapshot().History
	if len(hist) != 2 {
		t.Errorf("history: %+v", hist)
	}
}

func TestQuitDropsQueuedJobsAndNotesThemInHistory(t *testing.T) {
	q := newQueueApp(t)
	first := q.Install("a", false)
	q.waitLog(t, "start install a")
	second := q.Install("b", false)
	if err := q.ServiceShutdown(); err != nil {
		t.Fatal(err)
	}
	if d := q.waitDone(t, second); d.Success {
		t.Errorf("dropped: %+v", d)
	}
	q.finish(t, "a")
	q.waitDone(t, first)
	time.Sleep(100 * time.Millisecond)
	if strings.Contains(q.log(), "start install b") {
		t.Error("a dropped job ran")
	}
	var notes []store.HistoryEntry
	for _, h := range q.store.Snapshot().History {
		if h.Note != "" {
			notes = append(notes, h)
		}
	}
	if len(notes) != 1 || notes[0].Name != "Install b" || notes[0].Note != "quit" || notes[0].Action != "skipped" || notes[0].Success {
		t.Errorf("history notes: %+v", notes)
	}
}
