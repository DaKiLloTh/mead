package mcpserver

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestActivityLog(t *testing.T) {
	path := filepath.Join(t.TempDir(), "mead", "assistant-activity.jsonl")
	if got := ReadActivity(path); len(got) != 0 {
		t.Errorf("no log = %v", got)
	}
	for i := range keepActivity + 3 {
		tool := "search"
		if i == keepActivity+2 {
			tool = "list_installed"
		}
		if err := RecordActivity(path, Activity{Tool: tool, Outcome: Answered}); err != nil {
			t.Fatal(err)
		}
	}
	got := ReadActivity(path)
	if len(got) != keepActivity || got[0].Tool != "list_installed" {
		t.Errorf("kept %d, newest %+v", len(got), got[0])
	}
	if st, _ := os.Stat(path); st.Mode().Perm() != 0o600 {
		t.Errorf("mode = %v", st.Mode())
	}
	if err := os.WriteFile(path, []byte("rubbish\n{\"tool\":\"search\"}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := ReadActivity(path); len(got) != 1 {
		t.Errorf("a bad line wasn't skipped: %v", got)
	}
	if err := ClearActivity(path); err != nil || len(ReadActivity(path)) != 0 {
		t.Errorf("clear: %v", err)
	}
	if err := ClearActivity(path); err != nil {
		t.Errorf("clearing twice: %v", err)
	}
	if RecordActivity("", Activity{}) != nil || activityFileFor("") != "" {
		t.Error("no path should do nothing")
	}
	if !strings.HasSuffix(ActivityFile(), "assistant-activity.jsonl") {
		t.Error(ActivityFile())
	}
}

func TestAskedText(t *testing.T) {
	home, _ := os.UserHomeDir()
	if got := askedText(none{}); got != "" {
		t.Errorf("no arguments = %q", got)
	}
	if got := askedText(nameArgs{Name: "wget"}); got != `{"name":"wget"}` {
		t.Errorf("name = %q", got)
	}
	if got := askedText(map[string]string{"dir": home + "/code"}); got != `{"dir":"~/code"}` {
		t.Errorf("home = %q", got)
	}
	if got := askedText(map[string]string{"x": strings.Repeat("a", 400)}); len(got) > maxAsked+4 || !strings.HasSuffix(got, "…") {
		t.Errorf("long = %d", len(got))
	}
	if got := askedText(func() {}); got != "" {
		t.Errorf("unmarshalable = %q", got)
	}
}

func TestEveryCallIsLogged(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	call(t, c, "package_info", map[string]any{"name": "wget"})
	f.err = os.ErrNotExist
	call(t, c, "list_installed", nil)
	f.err = nil
	f.perms.Tools["search"] = false
	call(t, c, "search", map[string]any{"query": "x"})
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.activity) != 3 {
		t.Fatalf("activity = %+v", f.activity)
	}
	a, b, d := f.activity[0], f.activity[1], f.activity[2]
	if a.Tool != "package_info" || a.Outcome != Answered || !strings.Contains(a.Asked, "wget") || a.Assistant != "test" || a.Time == "" {
		t.Errorf("answered = %+v", a)
	}
	if b.Outcome != Failed || b.Asked != "" || d.Outcome != TurnedOff {
		t.Errorf("failed %+v, off %+v", b, d)
	}
}

func TestRealRecordNamesTheAssistant(t *testing.T) {
	dir := t.TempDir()
	r := &Real{PermissionsPath: filepath.Join(dir, "assistants.json")}
	r.Record(Activity{Assistant: "Claude", Tool: "search"})
	r.Record(Activity{Assistant: "Claude", Tool: "search"})
	got := ReadActivity(filepath.Join(dir, "assistant-activity.jsonl"))
	if len(got) != 2 || !strings.Contains(got[0].Assistant, "Claude") || len(r.names) != 1 {
		t.Errorf("got %+v, names %v", got, r.names)
	}
}
