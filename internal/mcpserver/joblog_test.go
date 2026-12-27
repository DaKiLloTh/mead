package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestJobLogTool(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	got, isErr := call(t, c, "job_log", map[string]any{})
	if isErr || !strings.Contains(got, "Upgrade wget") || !strings.Contains(got, "Install jq") || f.last.Count != 3 {
		t.Errorf("default: %s, %v, count %d", got, isErr, f.last.Count)
	}
	got, _ = call(t, c, "job_log", map[string]any{"count": 99, "failedOnly": true})
	if strings.Contains(got, "Install jq") || !strings.Contains(got, "Upgrade wget") || f.last.Count != 10 {
		t.Errorf("failed only: %s, count %d", got, f.last.Count)
	}
	f.err = errors.New("boom")
	if _, isErr := call(t, c, "job_log", map[string]any{}); !isErr {
		t.Error("an error should reach the assistant")
	}
}

func TestJobLogCanBeTurnedOff(t *testing.T) {
	f := newFake()
	f.perms.Tools[JobLog] = false
	if names := toolNames(t, connect(t, f)); strings.Contains(names, JobLog) {
		t.Error("offered while off")
	}
}

func TestTrimJobs(t *testing.T) {
	lines := []string{"", "  "}
	for i := range 100 {
		lines = append(lines, fmt.Sprintf("line %d", i))
	}
	out := trimJobs([]JobRecord{{Output: lines}, {Output: []string{"a"}}})
	if len(out[0].Output) != jobLines || !out[0].Trimmed || out[0].Output[jobLines-1] != "line 99" {
		t.Errorf("long job: %d lines, trimmed %v", len(out[0].Output), out[0].Trimmed)
	}
	if out[1].Trimmed || len(out[1].Output) != 1 {
		t.Errorf("short job: %+v", out[1])
	}
	if clampCount(0) != 3 || clampCount(4) != 4 || clampCount(50) != 10 {
		t.Error("clampCount")
	}
}

func TestRealJobLog(t *testing.T) {
	t.Setenv("HOME", shortDir(t))
	t.Setenv("XDG_CONFIG_HOME", "")
	r := &Real{Launch: func() error { t.Error("job_log must not open mead"); return nil }}
	a, err := r.JobLog(context.Background(), 3)
	if err != nil || len(a.Jobs) != 0 || a.Note != notRunningNote {
		t.Errorf("mead closed: %+v, %v", a, err)
	}
	path := SocketPath()
	var asked ChangeRequest
	serve(t, path, func(string) bool { return true }, func(_ context.Context, req ChangeRequest) ChangeResult {
		asked = req
		return ChangeResult{Done: true, Jobs: []JobRecord{{Title: "Upgrade wget", Status: "failed", Output: []string{"x"}}}}
	})
	a, err = r.JobLog(context.Background(), 5)
	if err != nil || len(a.Jobs) != 1 || asked.Action != JobLog || asked.Count != 5 || a.Note != "" {
		t.Errorf("mead open: %+v, %v, %+v", a, err, asked)
	}
}

func TestRealJobLogEmptyAndRefused(t *testing.T) {
	t.Setenv("HOME", shortDir(t))
	t.Setenv("XDG_CONFIG_HOME", "")
	r := &Real{}
	res := ChangeResult{Done: true}
	serve(t, SocketPath(), func(string) bool { return true }, func(context.Context, ChangeRequest) ChangeResult { return res })
	if a, err := r.JobLog(context.Background(), 3); err != nil || !strings.Contains(a.Note, "hasn't run any jobs") {
		t.Errorf("empty: %+v, %v", a, err)
	}
	res = ChangeResult{Message: "The user hasn't allowed that."}
	if _, err := r.JobLog(context.Background(), 3); err == nil {
		t.Error("a refusal should be an error")
	}
}

func TestAuditPrompt(t *testing.T) {
	ctx := context.Background()
	f := newFake()
	res, err := connect(t, f).GetPrompt(ctx, &mcp.GetPromptParams{Name: "audit_my_mac"})
	if err != nil {
		t.Fatal(err)
	}
	text := res.Messages[0].Content.(*mcp.TextContent).Text
	names := toolNames(t, connect(t, f))
	for _, tool := range []string{"check_vulnerabilities", "find_broken_packages", "run_doctor", "disk_usage", "verify_packages", "list_updates", "list_leftovers"} {
		if !strings.Contains(text, tool) || !strings.Contains(names, tool) {
			t.Errorf("the prompt and the tools disagree on %s", tool)
		}
	}
	f.perms.Tools["check_vulnerabilities"] = false
	if _, err := connect(t, f).GetPrompt(ctx, &mcp.GetPromptParams{Name: "audit_my_mac"}); err == nil {
		t.Error("offered with check_vulnerabilities off")
	}
}
