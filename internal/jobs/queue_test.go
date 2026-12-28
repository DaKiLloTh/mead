package jobs

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// A fake brew that behaves like Homebrew's lock. A changing command takes the
// lock (a directory), logs "start NAME", waits until the test creates go-NAME,
// logs "end NAME" and lets go. If the lock is already held it logs "OVERLAP"
// and fails, which is what two real brews would do. A name that starts with
// "bad" exits 1. Reading commands never touch the lock.
const fakeLockBrew = `#!/bin/sh
D="$(dirname "$0")"
cmd="$1"
name="$2"
case "$cmd" in
  info|search|outdated|doctor) echo "read $cmd $name" >> "$D/log"; echo "reading $name"; exit 0;;
esac
if ! mkdir "$D/lock" 2>/dev/null; then
  # Like Homebrew, take over a lock whose owner is dead.
  owner="$(cat "$D/lock/pid" 2>/dev/null)"
  if [ -z "$owner" ] || kill -0 "$owner" 2>/dev/null; then held=1; else rm -rf "$D/lock"; mkdir "$D/lock" 2>/dev/null || held=1; fi
fi
if [ -n "$held" ]; then
  echo "OVERLAP $cmd $name" >> "$D/log"
  echo "Error: another brew is running" >&2
  exit 1
fi
echo $$ > "$D/lock/pid"
echo "start $cmd $name" >> "$D/log"
echo "working on $name"
n=0
while [ ! -e "$D/go-$name" ] && [ $n -lt 500 ]; do sleep 0.01; n=$((n+1)); done
echo "end $cmd $name" >> "$D/log"
rm -rf "$D/lock"
case "$name" in bad*) exit 1;; esac
exit 0
`

type queueRig struct {
	dir string
	jm  *Manager
	rec *queueRecorder
}

// queueRecorder records every event in order, as the page would see them.
type queueRecorder struct {
	mu     sync.Mutex
	events []any
	names  []string
}

func (r *queueRecorder) emit(name string, data ...any) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.names = append(r.names, name)
	r.events = append(r.events, data[0])
}

func (r *queueRecorder) snapshot() []any {
	r.mu.Lock()
	defer r.mu.Unlock()
	return slices.Clone(r.events)
}

func (r *queueRecorder) done(id string) (DoneEvent, bool) {
	for _, e := range r.snapshot() {
		if d, ok := e.(DoneEvent); ok && d.ID == id {
			return d, true
		}
	}
	return DoneEvent{}, false
}

func (r *queueRecorder) start(id string) (StartEvent, bool) {
	for _, e := range r.snapshot() {
		if s, ok := e.(StartEvent); ok && s.ID == id {
			return s, true
		}
	}
	return StartEvent{}, false
}

// queueEvents is the positions announced for a job, in order.
func (r *queueRecorder) positions(id string) []int {
	var out []int
	for _, e := range r.snapshot() {
		if q, ok := e.(QueueEvent); ok && q.ID == id {
			out = append(out, q.Position)
		}
	}
	return out
}

func newQueueRig(t *testing.T) *queueRig {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "brew"), []byte(fakeLockBrew), 0o755); err != nil {
		t.Fatal(err)
	}
	masScript := filepath.Join(dir, "mas")
	if err := os.WriteFile(masScript, []byte("#!/bin/sh\necho mas-start >> \"$(dirname \"$0\")/log\"\nn=0\nwhile [ ! -e \"$(dirname \"$0\")/go-mas\" ] && [ $n -lt 500 ]; do sleep 0.01; n=$((n+1)); done\necho mas-end >> \"$(dirname \"$0\")/log\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	rec := &queueRecorder{}
	jm := NewManagerWithTools(
		func() (string, error) { return filepath.Join(dir, "brew"), nil },
		func() (string, error) { return masScript, nil },
		rec.emit)
	t.Cleanup(func() {
		// Let anything still running finish.
		for _, n := range []string{"a", "b", "c", "d", "e", "x", "mas", "bad", "late"} {
			_ = os.WriteFile(filepath.Join(dir, "go-"+n), nil, 0o644)
		}
	})
	return &queueRig{dir: dir, jm: jm, rec: rec}
}

func (q *queueRig) release(names ...string) {
	for _, n := range names {
		_ = os.WriteFile(filepath.Join(q.dir, "go-"+n), nil, 0o644)
	}
}

func (q *queueRig) log() []string {
	b, _ := os.ReadFile(filepath.Join(q.dir, "log"))
	return strings.Fields(strings.ReplaceAll(string(b), "\n", ";"))
}

func (q *queueRig) logLines() []string {
	b, _ := os.ReadFile(filepath.Join(q.dir, "log"))
	return strings.Split(strings.TrimSpace(string(b)), "\n")
}

func (q *queueRig) waitLine(t *testing.T, line string) {
	t.Helper()
	waitFor(t, "log line "+line, func() bool { return slices.Contains(q.logLines(), line) })
}

func (q *queueRig) waitDone(t *testing.T, id string) DoneEvent {
	t.Helper()
	var d DoneEvent
	waitFor(t, "job "+id+" done", func() bool { var ok bool; d, ok = q.rec.done(id); return ok })
	return d
}

func TestChangingJobsRunOneAtATimeInOrder(t *testing.T) {
	q := newQueueRig(t)
	ids := map[string]string{}
	for _, n := range []string{"a", "b", "c", "d", "e"} {
		ids[n] = q.jm.Start("Install "+n, "install", n)
	}
	// Only the first has started.
	q.waitLine(t, "start install a")
	time.Sleep(100 * time.Millisecond)
	if got := q.logLines(); len(got) != 1 {
		t.Fatalf("only the first job should run, log: %v", got)
	}
	for i, n := range []string{"a", "b", "c", "d", "e"} {
		s, _ := q.rec.start(ids[n])
		if s.Position != i || (i > 0 && s.WaitingFor != "Install a") {
			t.Errorf("%s: position %d waiting for %q, want %d waiting for Install a", n, s.Position, s.WaitingFor, i)
		}
	}
	for _, n := range []string{"a", "b", "c", "d", "e"} {
		q.release(n)
		if d := q.waitDone(t, ids[n]); !d.Success {
			t.Errorf("%s failed: %+v", n, d)
		}
	}
	want := []string{}
	for _, n := range []string{"a", "b", "c", "d", "e"} {
		want = append(want, "start install "+n, "end install "+n)
	}
	if got := q.logLines(); !slices.Equal(got, want) {
		t.Errorf("jobs overlapped or ran out of order:\n got %v\nwant %v", got, want)
	}
	if slices.Contains(strings.Fields(strings.Join(q.logLines(), " ")), "OVERLAP") {
		t.Error("two changing brew runs overlapped")
	}
	// A queued job hears its place fall to zero when it starts.
	if p := q.rec.positions(ids["e"]); len(p) == 0 || p[len(p)-1] != 0 {
		t.Errorf("e should end at position 0, got %v", p)
	}
	if p := q.rec.positions(ids["c"]); !slices.Contains(p, 1) {
		t.Errorf("c should have been told it was next, got %v", p)
	}
	if q.jm.Queued() != 0 || q.jm.Running() != 0 {
		t.Errorf("queued %d running %d after everything finished", q.jm.Queued(), q.jm.Running())
	}
}

func TestReadOnlyJobsDoNotWaitOrBlock(t *testing.T) {
	q := newQueueRig(t)
	install := q.jm.Start("Install a", "install", "a")
	q.waitLine(t, "start install a")
	info := q.jm.Start("Info x", "info", "x")
	d := q.waitDone(t, info)
	if !d.Success {
		t.Errorf("info failed: %+v", d)
	}
	if s, _ := q.rec.start(info); s.Position != 0 {
		t.Errorf("a read-only job queued at %d", s.Position)
	}
	if _, finished := q.rec.done(install); finished {
		t.Error("the install should still be running")
	}
	q.release("a")
	q.waitDone(t, install)
}

func TestAFailedJobDoesNotStopTheOnesBehindIt(t *testing.T) {
	q := newQueueRig(t)
	first := q.jm.Start("Install bad", "install", "bad")
	second := q.jm.Start("Install a", "install", "a")
	q.release("bad", "a")
	if d := q.waitDone(t, first); d.Success {
		t.Error("bad should have failed")
	}
	if d := q.waitDone(t, second); !d.Success {
		t.Errorf("a should have run after the failure: %+v", d)
	}
}

func TestCancellingAQueuedJobTakesItOutOfTheQueue(t *testing.T) {
	q := newQueueRig(t)
	var tracked []bool
	first := q.jm.Start("Install a", "install", "a")
	q.waitLine(t, "start install a")
	second := q.jm.StartTracked("Install b", func(ok bool) { tracked = append(tracked, ok) }, "install", "b")
	third := q.jm.Start("Install c", "install", "c")
	if !q.jm.Cancel(second) {
		t.Fatal("cancel found no queued job")
	}
	d := q.waitDone(t, second)
	if d.Success || d.Error != errCancelledQueued {
		t.Errorf("cancelled job: %+v", d)
	}
	if p := q.rec.positions(third); p[len(p)-1] != 1 {
		t.Errorf("c should move up to 1, got %v", p)
	}
	if q.jm.Cancel(second) {
		t.Error("a cancelled job can't be cancelled again")
	}
	q.release("a", "b", "c")
	q.waitDone(t, first)
	q.waitDone(t, third)
	if slices.Contains(q.logLines(), "start install b") {
		t.Error("the cancelled job ran")
	}
	if len(tracked) != 0 {
		t.Errorf("a job that never ran should not be recorded as done: %v", tracked)
	}
}

func TestCancellingTheRunningJobStartsTheNext(t *testing.T) {
	q := newQueueRig(t)
	first := q.jm.Start("Install a", "install", "a")
	q.waitLine(t, "start install a")
	second := q.jm.Start("Install b", "install", "b")
	if !q.jm.Cancel(first) {
		t.Fatal("cancel found no running job")
	}
	if d := q.waitDone(t, first); d.Success {
		t.Error("a killed job should fail")
	}
	q.waitLine(t, "start install b")
	q.release("b")
	q.waitDone(t, second)
}

func TestRunNextMovesAJobToTheFront(t *testing.T) {
	q := newQueueRig(t)
	q.jm.Start("Install a", "install", "a")
	q.waitLine(t, "start install a")
	b := q.jm.Start("Install b", "install", "b")
	c := q.jm.Start("Install c", "install", "c")
	d := q.jm.Start("Install d", "install", "d")
	if !q.jm.RunNext(d) {
		t.Fatal("RunNext found no queued job")
	}
	if q.jm.RunNext("nope") {
		t.Error("RunNext on an unknown job")
	}
	if !q.jm.RunNext(d) {
		t.Error("a job that is already next stays next")
	}
	if p := q.rec.positions(d); p[len(p)-1] != 1 {
		t.Errorf("d should be 1, got %v", p)
	}
	if p := q.rec.positions(b); p[len(p)-1] != 2 {
		t.Errorf("b should be 2, got %v", p)
	}
	q.release("a", "b", "c", "d")
	q.waitDone(t, b)
	q.waitDone(t, c)
	var starts []string
	for _, l := range q.logLines() {
		if strings.HasPrefix(l, "start") {
			starts = append(starts, l)
		}
	}
	want := []string{"start install a", "start install d", "start install b", "start install c"}
	if !slices.Equal(starts, want) {
		t.Errorf("order %v, want %v", starts, want)
	}
}

func TestDropQueuedOnQuit(t *testing.T) {
	q := newQueueRig(t)
	var dropped []string
	q.jm.OnDropped(func(title, reason string) { dropped = append(dropped, title+"/"+reason) })
	first := q.jm.Start("Install a", "install", "a")
	q.waitLine(t, "start install a")
	b := q.jm.Start("Install b", "install", "b")
	c := q.jm.Start("Install c", "install", "c")
	q.jm.DropQueued(DropQuit)
	if !slices.Equal(dropped, []string{"Install b/quit", "Install c/quit"}) && !slices.Equal(dropped, []string{"Install c/quit", "Install b/quit"}) {
		t.Errorf("dropped: %v", dropped)
	}
	for _, id := range []string{b, c} {
		if d := q.waitDone(t, id); d.Success || d.Error != errDroppedQuit {
			t.Errorf("dropped job: %+v", d)
		}
	}
	// What was running finishes; nothing starts after it.
	q.release("a", "b", "c")
	q.waitDone(t, first)
	time.Sleep(100 * time.Millisecond)
	if got := q.logLines(); !slices.Equal(got, []string{"start install a", "end install a"}) {
		t.Errorf("log after quit: %v", got)
	}
	// A job asked for while quitting is dropped, not started.
	late := q.jm.Start("Install late", "install", "late")
	if d := q.waitDone(t, late); d.Success || d.Error != errDroppedQuit {
		t.Errorf("late job: %+v", d)
	}
}

func TestMasJobsQueueApartFromBrew(t *testing.T) {
	q := newQueueRig(t)
	brew := q.jm.Start("Install a", "install", "a")
	q.waitLine(t, "start install a")
	mas := q.jm.StartMas("Install App Store app 1", "install", "1")
	q.waitLine(t, "mas-start")
	if s, _ := q.rec.start(mas); s.Position != 0 {
		t.Errorf("a mas job should not wait for brew, position %d", s.Position)
	}
	mas2 := q.jm.StartMas("Install App Store app 2", "install", "2")
	if s, _ := q.rec.start(mas2); s.Position != 1 || s.WaitingFor != "Install App Store app 1" {
		t.Errorf("a second mas job waits for the first: %+v", s)
	}
	q.release("a", "mas")
	q.waitDone(t, brew)
	q.waitDone(t, mas)
	q.waitDone(t, mas2)
	if s, _ := q.rec.start(mas); !s.Interactive {
		t.Error("a mas job is still interactive")
	}
}

func TestSequencesAndElevatedUninstallsQueueWithBrewJobs(t *testing.T) {
	q := newQueueRig(t)
	first := q.jm.Start("Install a", "install", "a")
	q.waitLine(t, "start install a")
	seq := q.jm.StartSequence("Upgrade b", nil, []string{"upgrade", "b"})
	un := q.jm.StartElevatedUninstall("Uninstall c", nil, []string{"uninstall", "c"})
	if s, _ := q.rec.start(seq); s.Position != 1 {
		t.Errorf("sequence position %d", s.Position)
	}
	if s, _ := q.rec.start(un); s.Position != 2 {
		t.Errorf("uninstall position %d", s.Position)
	}
	q.release("a", "b", "c")
	for _, id := range []string{first, seq, un} {
		if d := q.waitDone(t, id); !d.Success {
			t.Errorf("%s: %+v", id, d)
		}
	}
	if got := q.logLines(); slices.Contains(got, "OVERLAP upgrade b") || slices.Contains(got, "OVERLAP uninstall c") {
		t.Errorf("overlap: %v", got)
	}
	want := []string{"start install a", "end install a", "start upgrade b", "end upgrade b", "start uninstall c", "end uninstall c"}
	if got := q.logLines(); !slices.Equal(got, want) {
		t.Errorf("order %v want %v", got, want)
	}
}

func TestSequenceOfReadsDoesNotQueue(t *testing.T) {
	q := newQueueRig(t)
	q.jm.Start("Install a", "install", "a")
	q.waitLine(t, "start install a")
	seq := q.jm.StartSequence("Look", nil, []string{"info", "x"})
	q.waitDone(t, seq)
	if s, _ := q.rec.start(seq); s.Position != 0 {
		t.Errorf("position %d", s.Position)
	}
}

// A job that waits on macOS still gets the "waiting" watcher once it runs, and
// its process group is still killed by Cancel.
func TestQueuedJobIsWatchedAndCancelledAsAGroupOnceItRuns(t *testing.T) {
	dir := fakeBrewDir(t, "hdiutil", "wait")
	jm, rec := waitingManager(dir)
	// Job 1 holds the queue until released; job 2 is the fake that waits on hdiutil.
	hold := filepath.Join(dir, "hold")
	script := `#!/bin/sh
D="$(dirname "$0")"
if [ "$1" = "install" ]; then
  while [ ! -e "$D/hold" ]; do sleep 0.01; done
  exit 0
fi
exec sh "$D/real-brew" "$@"
`
	if err := os.Rename(filepath.Join(dir, "brew"), filepath.Join(dir, "real-brew")); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "brew"), []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	jm.Start("Install a", "install", "a")
	id := jm.Start("Upgrade some-app", "upgrade", "some-app")
	time.Sleep(500 * time.Millisecond)
	if r := rec.reasons(); len(r) != 0 {
		t.Errorf("a queued job is not waiting on macOS: %v", r)
	}
	if err := os.WriteFile(hold, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "disk image wait", func() bool { return slices.Contains(rec.reasons(), WaitDiskImage) })
	raw, err := os.ReadFile(filepath.Join(dir, "child.pid"))
	if err != nil {
		t.Fatal(err)
	}
	var child int
	for _, c := range strings.TrimSpace(string(raw)) {
		child = child*10 + int(c-'0')
	}
	if !jm.Cancel(id) {
		t.Fatal("cancel found no job")
	}
	waitFor(t, "fake hdiutil stopped with brew", func() bool { return !processAlive(child) })
}

func TestDryRunLogsEachJobWhenItWouldStartInOrder(t *testing.T) {
	jm, rec, brewMarker, _ := dryManager(t)
	t.Setenv("MEAD_DRY_RUN_HOLD_MS", "150")
	var ids []string
	for _, n := range []string{"a", "b", "c"} {
		ids = append(ids, jm.Start("Install "+n, "install", n))
	}
	time.Sleep(60 * time.Millisecond)
	if rec.hasLine("dry run: would run brew install b") {
		t.Error("b logged before a finished")
	}
	waitFor(t, "all done", func() bool { _, d := rec.events(); return len(d) == 3 })
	if ran(brewMarker) {
		t.Error("brew actually ran")
	}
	var lines []string
	for _, o := range rec.outputs {
		lines = append(lines, o.Line)
	}
	want := []string{"dry run: would run brew install a", "dry run: would run brew install b", "dry run: would run brew install c"}
	if !slices.Equal(lines, want) {
		t.Errorf("lines %v", lines)
	}
	_, dones := rec.events()
	for i, d := range dones {
		if d.ID != ids[i] || !d.Success {
			t.Errorf("done %d: %+v", i, d)
		}
	}
}

func TestDryRunHeldJobCanBeCancelled(t *testing.T) {
	jm, rec, _, _ := dryManager(t)
	t.Setenv("MEAD_DRY_RUN_HOLD_MS", "5000")
	var onDone []bool
	id := jm.StartTracked("Install a", func(ok bool) { onDone = append(onDone, ok) }, "install", "a")
	next := jm.Start("Install b", "install", "b")
	waitFor(t, "a logged", func() bool { return rec.hasLine("dry run: would run brew install a") })
	if !jm.Cancel(id) {
		t.Fatal("cancel found nothing")
	}
	waitFor(t, "a done", func() bool { _, d := rec.events(); return len(d) >= 1 })
	if _, d := rec.events(); d[0].ID != id || d[0].Success {
		t.Errorf("done %+v", d[0])
	}
	waitFor(t, "b logged", func() bool { return rec.hasLine("dry run: would run brew install b") })
	jm.Cancel(next)
}

func TestSubmitWithNoLaneNeverWaits(t *testing.T) {
	jm := NewManagerWithTools(func() (string, error) { return "", os.ErrNotExist }, func() (string, error) { return "", os.ErrNotExist }, (&queueRecorder{}).emit)
	if !jm.submit("", "x", StartEvent{ID: "x"}, ChangeInfo{}, func() {}) {
		t.Error("a job with no lane should start at once")
	}
	if jm.Queued() != 0 {
		t.Error("queued")
	}
	jm.release("not-a-job")
}

func TestCancelledAndDroppedQueuedJobsCallOnNotRunNotOnDone(t *testing.T) {
	q := newQueueRig(t)
	var done []bool
	notRun := map[string]string{}
	var mu sync.Mutex
	watch := func(id string) {
		q.jm.OnNotRun(id, func(r string) { mu.Lock(); notRun[id] = r; mu.Unlock() })
	}
	first := q.jm.Start("Install a", "install", "a")
	q.waitLine(t, "start install a")
	second := q.jm.StartTracked("Install b", func(ok bool) { done = append(done, ok) }, "install", "b")
	third := q.jm.StartTracked("Install c", func(ok bool) { done = append(done, ok) }, "install", "c")
	watch(second)
	if !q.jm.Cancel(second) {
		t.Fatal("not cancelled")
	}
	d := q.waitDone(t, second)
	if !d.Cancelled || d.Success {
		t.Errorf("cancelled job: %+v", d)
	}
	// Asking after the fact still hears about it.
	q.jm.OnNotRun(second, func(r string) { mu.Lock(); notRun[second+"late"] = r; mu.Unlock() })
	watch(third)
	q.jm.DropQueued(DropQuit)
	q.waitDone(t, third)
	mu.Lock()
	defer mu.Unlock()
	if notRun[second] != errCancelledQueued || notRun[second+"late"] != errCancelledQueued || notRun[third] != errDroppedQuit {
		t.Errorf("notRun = %v", notRun)
	}
	if d, _ := q.rec.done(third); !d.Cancelled {
		t.Errorf("dropped job: %+v", d)
	}
	if len(done) != 0 {
		t.Errorf("onDone ran for jobs that never ran: %v", done)
	}
	q.release("a")
	q.waitDone(t, first)
}
