package jobs

import (
	"context"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// hookLog records what the before-change hook was told, and checks the
// brew job hadn't started when it ran.
type hookLog struct {
	mu     sync.Mutex
	titles []string
	cmds   [][][]string
	q      *queueRig
	early  bool // true if brew had already started when a hook ran
	save   bool
	delay  time.Duration
}

func (h *hookLog) hook(_ context.Context, c ChangeInfo) bool {
	title, cmds := c.Title, c.Cmds
	time.Sleep(h.delay)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.titles = append(h.titles, title)
	h.cmds = append(h.cmds, cmds)
	if len(h.q.logLines()) > 0 && h.q.logLines()[0] != "" {
		for _, l := range h.q.logLines() {
			if strings.HasPrefix(l, "start") {
				h.early = true
			}
		}
	}
	return h.save
}

func (h *hookLog) told() []string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.Clone(h.titles)
}

func TestBeforeChangeRunsBeforeTheJobAndNotesIt(t *testing.T) {
	q := newQueueRig(t)
	h := &hookLog{q: q, save: true, delay: 50 * time.Millisecond}
	q.jm.SetBeforeChange(h.hook)
	start := time.Now()
	id := q.jm.Start("Install a", "install", "a")
	if time.Since(start) > 40*time.Millisecond {
		t.Error("Start waited for the hook")
	}
	q.waitLine(t, "start install a")
	q.release("a")
	if d := q.waitDone(t, id); !d.Success {
		t.Fatalf("done = %+v", d)
	}
	if got := h.told(); !slices.Equal(got, []string{"Install a"}) {
		t.Errorf("told %v", got)
	}
	if h.early {
		t.Error("brew started before the hook finished")
	}
	noted := false
	for _, e := range q.rec.snapshot() {
		if o, ok := e.(OutputEvent); ok && o.ID == id && strings.Contains(o.Line, "snapshot") {
			noted = true
		}
	}
	if !noted {
		t.Error("the job's output doesn't say a snapshot was saved")
	}
}

func TestBeforeChangeRunsForQueuedJobsWhenTheirTurnComes(t *testing.T) {
	q := newQueueRig(t)
	h := &hookLog{q: q}
	q.jm.SetBeforeChange(h.hook)
	a := q.jm.Start("Install a", "install", "a")
	b := q.jm.StartSequence("Upgrade all packages", nil, []string{"upgrade", "--formula"}, []string{"upgrade", "--cask"})
	q.waitLine(t, "start install a")
	if got := h.told(); !slices.Equal(got, []string{"Install a"}) {
		t.Fatalf("a queued job ran its hook early: %v", got)
	}
	q.release("a", "--formula", "--cask")
	q.waitDone(t, a)
	q.waitDone(t, b)
	if got := h.told(); !slices.Equal(got, []string{"Install a", "Upgrade all packages"}) {
		t.Errorf("told %v", got)
	}
	if h.cmds[1][0][0] != "upgrade" || len(h.cmds[1]) != 2 {
		t.Errorf("cmds = %v", h.cmds[1])
	}
}

func TestBeforeChangeSkipsJobsThatDoNotTouchPackages(t *testing.T) {
	q := newQueueRig(t)
	h := &hookLog{q: q}
	q.jm.SetBeforeChange(h.hook)
	ids := []string{
		q.jm.Start("Pin a", "pin", "a"),
		q.jm.Start("Doctor", "doctor"),
		q.jm.Start("Info a", "info", "a"),
	}
	q.release("a")
	for _, id := range ids {
		q.waitDone(t, id)
	}
	if got := h.told(); len(got) != 0 {
		t.Errorf("hook ran for %v", got)
	}
	q.jm.SetBeforeChange(nil)
	id := q.jm.Start("Install x", "install", "x")
	q.release("x")
	q.waitDone(t, id)
	if got := h.told(); len(got) != 0 {
		t.Errorf("hook ran after it was removed: %v", got)
	}
}

func TestTouchesPackages(t *testing.T) {
	yes := [][]string{{"install", "a"}, {"upgrade"}, {"--debug", "uninstall", "x"}, {"cleanup", "-s"}, {"bundle", "install"}, {"autoremove"}, {"untap", "a/b"}, {"rm", "x"}, {"migrate", "x"}}
	for _, c := range yes {
		if !touchesPackages([][]string{c}) {
			t.Errorf("%v should count", c)
		}
	}
	no := [][]string{{"pin", "a"}, {"services", "start", "x"}, {"update"}, {"link", "a"}, {"analytics", "off"}, {}, {"--version"}, {"info", "install"}}
	for _, c := range no {
		if touchesPackages([][]string{c}) {
			t.Errorf("%v should not count", c)
		}
	}
	if !touchesPackages([][]string{{"pin", "a"}, {"install", "b"}}) {
		t.Error("a list counts when any command does")
	}
	if touchesPackages(nil) {
		t.Error("no commands counts")
	}
}

// A hook that waits until it is cancelled, as a snapshot read does.
func waitsForCancel(started chan<- struct{}, ended chan<- error) func(context.Context, ChangeInfo) bool {
	return func(ctx context.Context, _ ChangeInfo) bool {
		started <- struct{}{}
		select {
		case <-ctx.Done():
			ended <- ctx.Err()
		case <-time.After(5 * time.Second):
			ended <- nil
		}
		return false
	}
}

func TestCancelDuringTheHookCancelsTheJobAndTheHook(t *testing.T) {
	q := newQueueRig(t)
	started, ended := make(chan struct{}, 2), make(chan error, 2)
	q.jm.SetBeforeChange(waitsForCancel(started, ended))
	var ran []bool
	first := q.jm.StartTracked("Install a", func(ok bool) { ran = append(ran, ok) }, "install", "a")
	<-started
	notRun := make(chan string, 1)
	q.jm.OnNotRun(first, func(r string) { notRun <- r })
	second := q.jm.Start("Pin b", "pin", "b")
	if !q.jm.Cancel(first) {
		t.Fatal("Cancel found nothing to cancel during the hook")
	}
	if err := <-ended; err == nil {
		t.Error("the hook was not told to stop")
	}
	d := q.waitDone(t, first)
	if d.Success || !d.Cancelled || d.Error != errCancelledQueued {
		t.Errorf("done = %+v", d)
	}
	select {
	case r := <-notRun:
		if r != errCancelledQueued {
			t.Errorf("reason = %q", r)
		}
	case <-time.After(2 * time.Second):
		t.Error("OnNotRun was not called")
	}
	q.release("a", "b")
	q.waitDone(t, second)
	if slices.Contains(q.logLines(), "start install a") {
		t.Error("brew ran the cancelled job")
	}
	if len(ran) != 0 {
		t.Errorf("onDone for a job that never ran: %v", ran)
	}
	if q.jm.Cancel(first) {
		t.Error("a cancelled job was cancelled twice")
	}
}

func TestCancelledJobHandsTheQueueToTheNext(t *testing.T) {
	q := newQueueRig(t)
	started, ended := make(chan struct{}, 2), make(chan error, 2)
	hold := true
	q.jm.SetBeforeChange(func(ctx context.Context, c ChangeInfo) bool {
		if hold {
			hold = false
			return waitsForCancel(started, ended)(ctx, c)
		}
		return false
	})
	first := q.jm.Start("Install a", "install", "a")
	<-started
	next := q.jm.Start("Install b", "install", "b")
	q.jm.Cancel(first)
	q.waitLine(t, "start install b")
	q.release("b")
	if d := q.waitDone(t, next); !d.Success {
		t.Errorf("next job: %+v", d)
	}
}

func TestUpgradeAllIsAKindNotATitle(t *testing.T) {
	q := newQueueRig(t)
	var mu sync.Mutex
	got := map[string]bool{}
	q.jm.SetBeforeChange(func(_ context.Context, c ChangeInfo) bool {
		mu.Lock()
		defer mu.Unlock()
		got[c.Title] = c.UpgradeAll
		return false
	})
	// Upgrade all with some packages snoozed names the rest.
	a := q.jm.StartUpgradeAll("Upgrade all packages", nil, []string{"upgrade", "x"}, []string{"upgrade", "y"})
	q.waitLine(t, "start upgrade x")
	q.release("x", "y")
	q.waitDone(t, a)
	b := q.jm.StartSequence("Upgrade all of them", nil, []string{"upgrade", "z"})
	q.waitLine(t, "start upgrade z")
	q.release("z")
	q.waitDone(t, b)
	c := q.jm.Start("Upgrade allure", "upgrade", "allure")
	q.waitLine(t, "start upgrade allure")
	q.release("allure")
	q.waitDone(t, c)
	mu.Lock()
	defer mu.Unlock()
	if !got["Upgrade all packages"] || got["Upgrade all of them"] || got["Upgrade allure"] {
		t.Errorf("kinds = %v", got)
	}
}
