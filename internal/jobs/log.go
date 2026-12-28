package jobs

import (
	"sync"
	"time"

	"mead/internal/failexplain"
)

const (
	// keepJobs is how many finished jobs the log remembers.
	keepJobs = 20
	// keepLines is how many output lines it keeps for each job. A long job
	// keeps its last lines, which is where a failure shows.
	keepLines = 200
	// maxLineLen cuts a line that's longer than a person would read.
	maxLineLen = 500
)

// LogEntry is one job in the log.
type LogEntry struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	// Command is the command line a brew job ran, when it is known.
	Command string `json:"command,omitempty"`
	// Started is when the job began, in RFC 3339. It is empty while the job
	// waits in the queue (Queued says when it was asked for).
	Started string `json:"started,omitempty"`
	// Status is "queued", "running", "succeeded", "failed" or "cancelled".
	Status   string `json:"status"`
	ExitCode int    `json:"exitCode,omitempty"`
	Error    string `json:"error,omitempty"`
	// Position is a queued job's place in line: 1 runs next, and that many
	// jobs, counting the running one, are ahead of it. Zero once it runs.
	Position int `json:"position,omitempty"`
	// WaitingFor is the title of the running job a queued job waits for.
	WaitingFor string `json:"waitingFor,omitempty"`
	// Queued is when a job that had to wait was asked for, in RFC 3339.
	Queued string `json:"queued,omitempty"`
	// Waiting says, in a sentence, what a running job is waiting on while it
	// prints nothing. Empty when it isn't waiting.
	Waiting string `json:"waiting,omitempty"`
	// Progress is where a running job is, when its output said. Empty once it ends.
	Progress *Progress `json:"progress,omitempty"`
	// Explanation says in plain words what went wrong, for a failed job whose
	// output matches a known failure.
	Explanation *failexplain.Explanation `json:"explanation,omitempty"`
	// Output is the last lines of what the job printed.
	Output []string `json:"output"`
	// Trimmed says earlier lines were dropped.
	Trimmed bool `json:"trimmed,omitempty"`
}

// Log remembers the output of recent jobs in memory, so an assistant can
// explain a failure after the job console has been closed. It is empty when
// mead starts, and nothing is written to disk.
type Log struct {
	mu      sync.Mutex
	entries []*LogEntry // oldest first
	now     func() time.Time
}

// NewLog makes an empty log.
func NewLog() *Log { return &Log{now: time.Now} }

// Record takes an event the way the job manager emits it. It ignores events
// it doesn't know.
func (l *Log) Record(name string, data ...any) {
	if len(data) == 0 {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	switch ev := data[0].(type) {
	case StartEvent:
		if name != eventJobStart {
			return
		}
		now := l.now().Format(time.RFC3339)
		e := &LogEntry{ID: ev.ID, Title: ev.Title, Command: ev.Command, Started: now, Status: "running", Output: []string{}}
		if ev.Position > 0 {
			e.Status, e.Position, e.WaitingFor, e.Queued, e.Started = "queued", ev.Position, ev.WaitingFor, now, ""
		}
		l.entries = append(l.entries, e)
		l.dropOld()
	case OutputEvent:
		if e := l.find(ev.ID); e != nil && name == eventJobOutput {
			line := ev.Line
			if len(line) > maxLineLen {
				line = line[:maxLineLen] + "..."
			}
			e.Output = append(e.Output, line)
			if len(e.Output) > keepLines {
				e.Output = e.Output[len(e.Output)-keepLines:]
				e.Trimmed = true
			}
		}
	case QueueEvent:
		if e := l.find(ev.ID); e != nil && name == eventJobQueue && (e.Status == "queued" || e.Status == "running") {
			e.Position, e.WaitingFor = ev.Position, ev.WaitingFor
			if ev.Position == 0 && e.Status == "queued" {
				e.Status, e.Started = "running", l.now().Format(time.RFC3339)
			}
		}
	case ProgressEvent:
		if e := l.find(ev.ID); e != nil && name == eventJobProgress && e.Status == "running" {
			p := ev.Progress
			e.Progress = &p
		}
	case WaitingEvent:
		if e := l.find(ev.ID); e != nil && name == eventJobWaiting {
			e.Waiting = waitingText(ev.Reason)
		}
	case DoneEvent:
		if e := l.find(ev.ID); e != nil && name == eventJobDone {
			e.Waiting, e.Position, e.WaitingFor, e.Progress = "", 0, "", nil
			e.Status, e.ExitCode, e.Error = "failed", ev.ExitCode, ev.Error
			if ev.Success {
				e.Status = "succeeded"
			}
			if ev.Cancelled {
				e.Status = "cancelled"
			}
			// A job that did not fail, or never started, has nothing to explain.
			if e.Status == "failed" {
				e.Explanation = failexplain.Explain(ev.ExitCode, ev.Error, e.Output)
			}
		}
	}
}

func (l *Log) find(id string) *LogEntry {
	for i := len(l.entries) - 1; i >= 0; i-- {
		if l.entries[i].ID == id {
			return l.entries[i]
		}
	}
	return nil
}

// dropOld forgets the oldest finished jobs beyond keepJobs.
func (l *Log) dropOld() {
	for len(l.entries) > keepJobs {
		drop := -1
		for i, e := range l.entries {
			if e.Status != "running" && e.Status != "queued" {
				drop = i
				break
			}
		}
		if drop < 0 {
			return
		}
		l.entries = append(l.entries[:drop], l.entries[drop+1:]...)
	}
}

// Find is the job with this id, as a copy.
func (l *Log) Find(id string) (LogEntry, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	e := l.find(id)
	if e == nil {
		return LogEntry{}, false
	}
	c := *e
	c.Output = append([]string{}, e.Output...)
	return c, true
}

// Recent is the last n jobs, newest first, as copies.
func (l *Log) Recent(n int) []LogEntry {
	l.mu.Lock()
	defer l.mu.Unlock()
	out := []LogEntry{}
	for i := len(l.entries) - 1; i >= 0 && len(out) < n; i-- {
		e := *l.entries[i]
		e.Output = append([]string{}, e.Output...)
		if e.Progress != nil {
			p := *e.Progress
			e.Progress = &p
		}
		out = append(out, e)
	}
	return out
}

// Entry is a copy of the log entry for job id.
func (l *Log) Entry(id string) (LogEntry, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	e := l.find(id)
	if e == nil {
		return LogEntry{}, false
	}
	c := *e
	c.Output = append([]string{}, e.Output...)
	return c, true
}
