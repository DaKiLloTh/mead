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
