package jobs

import (
	"errors"
	"slices"
	"strings"
	"testing"
)

func (q *queueRig) output(id string) string {
	var lines []string
	for _, e := range q.rec.snapshot() {
		if o, ok := e.(OutputEvent); ok && o.ID == id {
			lines = append(lines, o.Line)
		}
	}
	return strings.Join(lines, "\n")
}

func TestStartTaskSavesASnapshotFirstThenRunsAndRecords(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "")
	q := newQueueRig(t)
	h := &hookLog{q: q, save: true}
	q.jm.SetBeforeChange(h.hook)
	ran, recorded := false, []bool{}
	id := q.jm.StartTask("Remove entry", "remove x", "remove x", func(ok bool) { recorded = append(recorded, ok) },
		func(out func(string)) error { ran = true; out("done it"); return nil })
	if d := q.waitDone(t, id); !d.Success {
		t.Fatalf("done = %+v", d)
	}
	if !ran || !slices.Equal(recorded, []bool{true}) {
		t.Errorf("ran %v, recorded %v", ran, recorded)
	}
	if got := h.told(); !slices.Equal(got, []string{"Remove entry"}) {
		t.Errorf("the snapshot hook was told %v", got)
	}
	if out := q.output(id); !strings.Contains(out, "snapshot") || !strings.Contains(out, "done it") {
		t.Errorf("output = %q", out)
	}
}

func TestStartTaskReportsAFailure(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "")
	q := newQueueRig(t)
	id := q.jm.StartTask("Remove entry", "remove x", "remove x", nil, func(func(string)) error { return errors.New("no way") })
	d := q.waitDone(t, id)
	if d.Success || d.Error != "no way" {
		t.Errorf("done = %+v", d)
	}
}

func TestStartTaskWaitsForTheJobAheadOfIt(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "")
	q := newQueueRig(t)
	first := q.jm.Start("Install a", "install", "a")
	q.waitLine(t, "start install a")
	ran := make(chan struct{}, 1)
	id := q.jm.StartTask("Remove entry", "remove x", "remove x", nil, func(func(string)) error { ran <- struct{}{}; return nil })
	select {
	case <-ran:
		t.Fatal("the task ran while an install was running")
	default:
	}
	q.release("a")
	q.waitDone(t, first)
	if d := q.waitDone(t, id); !d.Success {
		t.Errorf("done = %+v", d)
	}
}

func TestStartTaskDryRunChangesNothing(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	q := newQueueRig(t)
	ran := false
	id := q.jm.StartTask("Remove entry", "remove x", "remove the Caskroom entry for x", nil, func(func(string)) error { ran = true; return nil })
	if d := q.waitDone(t, id); !d.Success {
		t.Fatalf("done = %+v", d)
	}
	if ran {
		t.Error("the task ran in a dry run")
	}
	if out := q.output(id); out != "dry run: would remove the Caskroom entry for x" {
		t.Errorf("output = %q", out)
	}
}
