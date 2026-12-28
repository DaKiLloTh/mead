package jobs

import (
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

func (h *hookLog) hook(title string, cmds [][]string) bool {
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
