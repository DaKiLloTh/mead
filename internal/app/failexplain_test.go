package app

import (
	"strings"
	"testing"

	"mead/internal/failexplain"
	"mead/internal/jobs"
	"mead/internal/mcpserver"
	"mead/internal/store"
)

func appWithJobs(t *testing.T) (*App, *jobs.Log) {
	t.Helper()
	jm := jobs.NewManagerWithTools(nil, nil, func(string, ...any) {})
	return &App{jobs: jm, store: store.NewInMemory()}, jm.Log()
}

func fail(l *jobs.Log, id, title string, lines ...string) {
	l.Record("job:start", jobs.StartEvent{ID: id, Title: title})
	for _, line := range lines {
		l.Record("job:output", jobs.OutputEvent{ID: id, Line: line})
	}
	l.Record("job:done", jobs.DoneEvent{ID: id, ExitCode: 1, Error: "exit status 1"})
}

func TestExplainJobReadsTheLog(t *testing.T) {
	a, l := appWithJobs(t)
	fail(l, "a", "Upgrade firefox", "==> Upgrading firefox", "chmod: Unable to change file mode on /Applications/Firefox.app/x: Operation not permitted")
	fail(l, "b", "Install x", "Error: nobody has seen this")
	l.Record("job:start", jobs.StartEvent{ID: "c", Title: "Install ok"})
	l.Record("job:done", jobs.DoneEvent{ID: "c", Success: true})

	x := a.ExplainJob("a")
	if x == nil || x.Kind != failexplain.AppManagement || !x.Retry || x.Action != failexplain.ActionOpenPrivacy {
		t.Fatalf("a: %+v", x)
	}
	for _, id := range []string{"b", "c", "nope"} {
		if a.ExplainJob(id) != nil {
			t.Errorf("%s was explained", id)
		}
	}
}

func TestExplainJobAddsFreeSpaceForADiskFull(t *testing.T) {
	a, l := appWithJobs(t)
	old := diskFree
	diskFree = func() int64 { return 1234567 }
	t.Cleanup(func() { diskFree = old })
	fail(l, "a", "Install llvm", "Error: Not enough disk space to extract:")
	if x := a.ExplainJob("a"); x == nil || x.Kind != failexplain.DiskFull || x.FreeBytes != 1234567 {
		t.Errorf("got %+v", x)
	}
	// The log's own explanation isn't changed.
	if e, _ := l.Entry("a"); e.Explanation.FreeBytes != 0 {
		t.Error("the stored explanation was changed")
	}
	if diskFreeReal := func() int64 { diskFree = old; return diskFree() }(); diskFreeReal <= 0 {
		t.Errorf("the real free space read %d", diskFreeReal)
	}
}

func TestJobLogCarriesExplanationAndProgress(t *testing.T) {
	a, l := appWithJobs(t)
	fail(l, "a", "Upgrade fd", "Error: GitHub API Error: API rate limit exceeded", "Rate limit exceeded for core resource (60 limit).", "Try again in 12 minutes, or:")
	l.Record("job:start", jobs.StartEvent{ID: "r", Title: "Upgrade all"})
	l.Record("job:progress", jobs.ProgressEvent{ID: "r", Progress: jobs.Progress{Step: "downloading", Package: "ripgrep", Index: 3, Total: 12, Percent: 45}})

	res := a.assistantJobLog(mcpserver.ChangeRequest{Action: mcpserver.JobLog, Count: 5})
	by := map[string]mcpserver.JobRecord{}
	for _, j := range res.Jobs {
		by[j.Title] = j
	}
	f := by["Upgrade fd"]
	if f.Explanation == nil || f.Explanation.Kind != "rateLimit" || !strings.Contains(f.Explanation.NextStep, "Wait") {
		t.Errorf("failed job: %+v", f)
	}
	r := by["Upgrade all"]
	if r.Step != "downloading" || r.Progress != "3 of 12: ripgrep, downloading 45%" {
		t.Errorf("running job: %+v", r)
	}
}
