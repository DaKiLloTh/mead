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
	a, err := r.JobLog(context.Background(), 3, false)
	if err != nil || len(a.Jobs) != 0 || a.Note != notRunningNote {
		t.Errorf("mead closed: %+v, %v", a, err)
	}
	path := SocketPath()
	var asked ChangeRequest
	serve(t, path, func(string) bool { return true }, func(_ context.Context, req ChangeRequest) ChangeResult {
		asked = req
		return ChangeResult{Done: true, Jobs: []JobRecord{{Title: "Upgrade wget", Status: "failed", Output: []string{"x"}}}}
	})
	a, err = r.JobLog(context.Background(), 5, false)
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
	if a, err := r.JobLog(context.Background(), 3, false); err != nil || !strings.Contains(a.Note, "hasn't run any jobs") {
		t.Errorf("empty: %+v, %v", a, err)
	}
	res = ChangeResult{Message: "The user hasn't allowed that."}
	if _, err := r.JobLog(context.Background(), 3, false); err == nil {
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

func TestCleanJobText(t *testing.T) {
	for in, want := range map[string]string{
		"\x1b[31mred\x1b[0m":      "red",
		"title\x1b]0;evil\x07 ok": "title ok",
		"a\x00b\rc\x08d":          "abcd",
		"a\u202eevil\u2066b":      "aevilb",
		"tab\there":               "tab here",
		"clone https://user:pa55@github.com/x/y.git":                      "clone https://[redacted]@github.com/x/y.git",
		"https://ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/x":   "https://[redacted]@github.com/x",
		"token ghp_abcdefghijklmnopqrstuvwxyz0123456789 end":              "token [redacted] end",
		"pat github_pat_11ABCDEFG0123456789_abcdefghijkl x":               "pat [redacted] x",
		"slack xoxb-1234567890-abcdefghij and xoxp-1234567890-zzzzzzzzzz": "slack [redacted] and [redacted]",
		"key AKIAIOSFODNN7EXAMPLE here":                                   "key [redacted] here",
		"Authorization: Bearer abcdefgh12345678":                          "Authorization: Bearer [redacted]",
		"HOMEBREW_GITHUB_API_TOKEN=abc123":                                "HOMEBREW_GITHUB_API_TOKEN=[redacted]",
		"==> Pouring wget--1.25.arm64.bottle.tar.gz":                      "==> Pouring wget--1.25.arm64.bottle.tar.gz",
		"see https://example.com/a@b":                                     "see https://example.com/a@b",
	} {
		if got := CleanJobText(in); got != want {
			t.Errorf("CleanJobText(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestJobLogIsLabelledUntrusted(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	got, _ := call(t, c, "job_log", map[string]any{})
	if !strings.Contains(got, `"untrusted":true`) && !strings.Contains(got, `"untrusted": true`) {
		t.Errorf("not labelled untrusted: %s", got)
	}
	if !strings.Contains(got, "untrusted text") {
		t.Errorf("no warning: %s", got)
	}
}

func TestTrimJobsCleansText(t *testing.T) {
	out := trimJobs([]JobRecord{{Title: "T\x1b[1m", Error: "bad \x1b[0m ghp_abcdefghijklmnopqrstuvwxyz0123456789", Output: []string{"\x1b[32mok\x1b[0m", "\x1b[0m"}}})
	if out[0].Title != "T" || strings.Contains(out[0].Error, "ghp_") || len(out[0].Output) != 1 || out[0].Output[0] != "ok" {
		t.Errorf("%+v", out[0])
	}
}

// The explanation quotes names from program output, so it is cleaned like the output is.
func TestTrimJobsCleansTheExplanationAndProgress(t *testing.T) {
	out := trimJobs([]JobRecord{{
		Title: "Upgrade", Status: "failed", Step: "down\x1b[1mloading", Progress: "3 of 12: x\x1b[0m",
		Explanation: &JobExplanation{Kind: "notFound", Summary: "Homebrew has nothing called \x1b[31mwgett\x1b[0m.",
			Cause: "c", NextStep: "n ghp_abcdefghijklmnopqrstuvwxyz0123456789", Command: "brew search \x1b[0mwgett"},
	}})
	x := out[0].Explanation
	if x == nil || x.Summary != "Homebrew has nothing called wgett." || strings.Contains(x.NextStep, "ghp_") || x.Command != "brew search wgett" {
		t.Fatalf("%+v", x)
	}
	if out[0].Step != "downloading" || out[0].Progress != "3 of 12: x" {
		t.Errorf("%+v", out[0])
	}
	// A job with none keeps none.
	if trimJobs([]JobRecord{{Title: "T"}})[0].Explanation != nil {
		t.Error("made one up")
	}
}
