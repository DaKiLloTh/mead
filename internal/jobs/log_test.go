package jobs

import (
	"fmt"
	"strings"
	"testing"
)

func TestLogRecordsAJob(t *testing.T) {
	l := NewLog()
	l.Record(eventJobStart, StartEvent{ID: "a", Title: "Upgrade wget"})
	l.Record(eventJobOutput, OutputEvent{ID: "a", Line: "Error: boom"})
	l.Record(eventJobOutput, OutputEvent{ID: "zzz", Line: "unknown job"})
	l.Record(eventJobDone, DoneEvent{ID: "a", Success: false, ExitCode: 1, Error: "exit status 1"})
	l.Record(eventJobStart, StartEvent{ID: "b", Title: "Install jq"})
	l.Record("other", "not an event")
	l.Record("job:start")
	got := l.Recent(5)
	if len(got) != 2 || got[0].ID != "b" || got[0].Status != "running" {
		t.Fatalf("newest first: %+v", got)
	}
	if got[1].Status != "failed" || got[1].ExitCode != 1 || got[1].Error == "" || len(got[1].Output) != 1 {
		t.Errorf("failed job: %+v", got[1])
	}
	l.Record(eventJobDone, DoneEvent{ID: "b", Success: true})
	if l.Recent(1)[0].Status != "succeeded" {
		t.Error("succeeded")
	}
	// Copies, so a caller can't change the log.
	got[1].Output[0] = "changed"
	if l.Recent(5)[1].Output[0] != "Error: boom" {
		t.Error("Recent returned the log's own slice")
	}
}

func TestLogKeepsTheEnd(t *testing.T) {
	l := NewLog()
	l.Record(eventJobStart, StartEvent{ID: "a"})
	for i := range keepLines + 50 {
		l.Record(eventJobOutput, OutputEvent{ID: "a", Line: fmt.Sprint("line ", i)})
	}
	l.Record(eventJobOutput, OutputEvent{ID: "a", Line: strings.Repeat("x", 2000)})
	e := l.Recent(1)[0]
	if len(e.Output) != keepLines || !e.Trimmed || len(e.Output[keepLines-1]) > maxLineLen+3 {
		t.Errorf("%d lines, trimmed %v", len(e.Output), e.Trimmed)
	}
}

func TestLogForgetsOldFinishedJobs(t *testing.T) {
	l := NewLog()
	l.Record(eventJobStart, StartEvent{ID: "running"})
	for i := range keepJobs + 5 {
		id := fmt.Sprint("j", i)
		l.Record(eventJobStart, StartEvent{ID: id})
		l.Record(eventJobDone, DoneEvent{ID: id, Success: true})
	}
	all := l.Recent(100)
	if len(all) != keepJobs {
		t.Errorf("kept %d", len(all))
	}
	if all[len(all)-1].ID != "running" {
		t.Error("a running job was forgotten")
	}
}

func TestLogRecordsAQueuedJob(t *testing.T) {
	l := NewLog()
	l.Record(eventJobStart, StartEvent{ID: "a", Title: "Install a"})
	l.Record(eventJobStart, StartEvent{ID: "b", Title: "Install b", Position: 1, WaitingFor: "Install a"})
	got := l.Recent(1)[0]
	if got.Status != "queued" || got.Position != 1 || got.WaitingFor != "Install a" || got.Queued == "" {
		t.Fatalf("queued entry: %+v", got)
	}
	l.Record(eventJobQueue, QueueEvent{ID: "b", Position: 2, WaitingFor: "Install z"})
	if got := l.Recent(1)[0]; got.Position != 2 || got.WaitingFor != "Install z" || got.Status != "queued" {
		t.Errorf("moved: %+v", got)
	}
	l.Record(eventJobQueue, QueueEvent{ID: "b"})
	got = l.Recent(1)[0]
	if got.Status != "running" || got.Position != 0 || got.WaitingFor != "" || got.Queued == "" {
		t.Errorf("started: %+v", got)
	}
	l.Record(eventJobQueue, QueueEvent{ID: "nobody", Position: 3})
	l.Record(eventJobDone, DoneEvent{ID: "b", Success: true})
	if got := l.Recent(1)[0]; got.Status != "succeeded" {
		t.Errorf("done: %+v", got)
	}
}

func TestLogCancelledQueuedJobFailsAndLosesItsPlace(t *testing.T) {
	l := NewLog()
	l.Record(eventJobStart, StartEvent{ID: "b", Title: "Install b", Position: 1, WaitingFor: "Install a"})
	l.Record(eventJobDone, DoneEvent{ID: "b", ExitCode: -1, Error: errCancelledQueued})
	got := l.Recent(1)[0]
	if got.Status != "failed" || got.Position != 0 || got.WaitingFor != "" || got.Error != errCancelledQueued {
		t.Errorf("cancelled: %+v", got)
	}
}

func TestLogKeepsQueuedJobsWhenForgettingOldOnes(t *testing.T) {
	l := NewLog()
	l.Record(eventJobStart, StartEvent{ID: "q", Title: "queued", Position: 1})
	for i := range keepJobs + 3 {
		id := fmt.Sprint("j", i)
		l.Record(eventJobStart, StartEvent{ID: id})
		l.Record(eventJobDone, DoneEvent{ID: id, Success: true})
	}
	if got := l.find("q"); got == nil {
		t.Error("a queued job was forgotten")
	}
}

func TestLogQueuedJobHasNoStartedTimeUntilItRuns(t *testing.T) {
	l := NewLog()
	l.Record(eventJobStart, StartEvent{ID: "a", Title: "Install a"})
	l.Record(eventJobStart, StartEvent{ID: "b", Title: "Install b", Position: 1, WaitingFor: "Install a"})
	got := l.Recent(1)[0]
	if got.Started != "" || got.Queued == "" || got.Status != "queued" {
		t.Errorf("queued: %+v", got)
	}
	l.Record(eventJobQueue, QueueEvent{ID: "b"})
	if got := l.Recent(1)[0]; got.Started == "" || got.Status != "running" {
		t.Errorf("running: %+v", got)
	}
}

func TestLogShowsACancelledJobAsCancelled(t *testing.T) {
	l := NewLog()
	l.Record(eventJobStart, StartEvent{ID: "b", Title: "Install b", Position: 1, WaitingFor: "Install a"})
	l.Record(eventJobDone, DoneEvent{ID: "b", ExitCode: -1, Error: errCancelledQueued, Cancelled: true})
	if got := l.Recent(1)[0]; got.Status != "cancelled" || got.Started != "" {
		t.Errorf("cancelled: %+v", got)
	}
}

func TestLogFindsAJobAndKeepsItsCommand(t *testing.T) {
	l := NewLog()
	l.Record(eventJobStart, StartEvent{ID: "a", Title: "Upgrade jq", Command: "brew upgrade jq"})
	l.Record(eventJobOutput, OutputEvent{ID: "a", Line: "Error: boom"})
	got, ok := l.Find("a")
	if !ok || got.Command != "brew upgrade jq" || len(got.Output) != 1 {
		t.Fatalf("found %+v, %v", got, ok)
	}
	got.Output[0] = "changed"
	if again, _ := l.Find("a"); again.Output[0] != "Error: boom" {
		t.Error("Find returned the log's own slice")
	}
	if _, ok := l.Find("nope"); ok {
		t.Error("found a job that isn't there")
	}
}
