package mcpserver

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"mead/internal/brew"
	"mead/internal/store"
)

func TestWindow(t *testing.T) {
	now := time.Date(2026, 12, 21, 12, 0, 0, 0, time.UTC)
	for days, want := range map[int]int{0: 14, 1: 20, 20: 1} {
		if since, until, err := window(days, "", now); err != nil || since.Day() != want || until != now {
			t.Errorf("%d days: %v %v, %v", days, since, until, err)
		}
	}
	since, until, err := window(3, "2026-12-15", now)
	if err != nil || since != time.Date(2026, 12, 12, 0, 0, 0, 0, time.UTC) || until != time.Date(2026, 12, 15, 0, 0, 0, 0, time.UTC) {
		t.Errorf("before a date: %v %v, %v", since, until, err)
	}
	if _, _, err := window(3, "Tuesday", now); err == nil || !strings.Contains(err.Error(), "2026-12-21") {
		t.Errorf("a day name was accepted: %v", err)
	}
	for _, days := range []int{-1, 91} {
		if _, _, err := window(days, "", now); err == nil {
			t.Errorf("%d days was accepted", days)
		}
	}
}

func TestRecentChanges(t *testing.T) {
	base := time.Date(2026, 12, 21, 12, 0, 0, 0, time.UTC)
	at := func(minutes int) time.Time { return base.Add(time.Duration(minutes) * time.Minute) }
	unix := func(minutes int) int64 { return at(minutes).Unix() }
	when := func(minutes int) string { return at(minutes).Local().Format(time.RFC3339) }
	hist := func(minutes int, action, name string, ok bool, via string) store.HistoryEntry {
		return store.HistoryEntry{Time: at(minutes).Format(time.RFC3339), Action: action, Name: name, Success: ok, Via: via}
	}
	got := recentChanges([]brew.BrewPackage{
		{Name: "node", InstalledVersion: "24", InstalledAt: unix(10), InstalledOnRequest: true},
		{Name: "openssl@3", InstalledVersion: "3.6", InstalledAt: unix(9)},
		{Name: "firefox", IsCask: true, InstalledVersion: "140", InstalledAt: unix(30)},
		{Name: "wget", InstalledVersion: "1.25", InstalledAt: unix(50), InstalledOnRequest: true},
		{Name: "tapped", InstalledVersion: "2", InstalledAt: unix(60), InstalledOnRequest: true},
		{Name: "old", InstalledVersion: "1", InstalledAt: unix(-100)},
		{Name: "after", InstalledVersion: "1", InstalledAt: unix(80)},
		{Name: "undated", InstalledVersion: "1"},
	}, []store.HistoryEntry{
		hist(-100, "install", "ancient", true, ""),
		hist(12, "upgrade", "node", true, "Claude"),
		hist(31, "install", "firefox", true, ""), // the formula, not the app
		hist(61, "install", "someone/tools/tapped", true, ""),
		hist(40, "uninstall", "jq", true, ""),
		hist(45, "install", "wget", true, ""), // before this version was installed
		hist(55, "upgrade", "wget", false, ""),
		{Time: "rubbish", Name: "x"},
		hist(70, "install", "later", true, ""),
	}, at(0), at(70))
	want := []Change{
		{Time: when(60), Action: "install", Name: "tapped", Version: "2"},
		{Time: when(55), Action: "upgrade", Name: "wget", Failed: true},
		{Time: when(50), Action: installedOrUpgraded, Name: "wget", Version: "1.25"},
		{Time: when(45), Action: "install", Name: "wget"},
		{Time: when(40), Action: "uninstall", Name: "jq"},
		{Time: when(31), Action: "install", Name: "firefox"},
		{Time: when(30), Action: installedOrUpgraded, Name: "firefox", Cask: true, Version: "140"},
		{Time: when(10), Action: "upgrade", Name: "node", Version: "24", AskedBy: "Claude"},
		{Time: when(9), Action: installedOrUpgraded, Name: "openssl@3", Version: "3.6", Dependency: true},
	}
	if !reflect.DeepEqual(got, want) {
		for _, c := range got {
			t.Logf("%+v", c)
		}
		t.Error("wrong changes")
	}
}

func TestServiceStatesLeaveOutTheCommand(t *testing.T) {
	code := 1
	got := serviceStates([]brew.Service{{Name: "pg", Status: "error", ExitCode: &code, Registered: true, Command: "pg --password=hunter2", LogPath: "/x"}})
	raw, _ := json.Marshal(got)
	if string(raw) != `[{"name":"pg","status":"error","running":false,"exitCode":1,"startsAtLogin":true}]` {
		t.Errorf("got %s", raw)
	}
}

func TestProblemTools(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	for _, tc := range []struct {
		tool, want string
		args       map[string]any
	}{
		{"list_recent_changes", `"name": "node"`, nil},
		{"list_services", `"status": "error"`, nil},
		{"run_doctor", "Unlinked kegs", nil},
	} {
		if got, isErr := call(t, c, tc.tool, tc.args); isErr || !strings.Contains(got, tc.want) {
			t.Errorf("%s = %s, %v", tc.tool, got, isErr)
		}
	}
	if age := time.Since(f.since); age < 6*24*time.Hour || age > 8*24*time.Hour {
		t.Errorf("looked back %v by default", age)
	}
	if got, isErr := call(t, c, "list_recent_changes", map[string]any{"days": 2, "before": "2026-12-15"}); isErr || f.until.Format(time.DateOnly) != "2026-12-15" || f.since.Format(time.DateOnly) != "2026-12-13" {
		t.Errorf("before a date: %s, %v, %v to %v", got, isErr, f.since, f.until)
	}
	if got, isErr := call(t, c, "list_recent_changes", map[string]any{"days": 1000}); !isErr || !strings.Contains(got, "1 to 90") {
		t.Errorf("1000 days: %s, %v", got, isErr)
	}
}

func TestWhatBrokePrompt(t *testing.T) {
	ctx := context.Background()
	f := newFake()
	res, err := connect(t, f).GetPrompt(ctx, &mcp.GetPromptParams{Name: "what_broke"})
	if err != nil {
		t.Fatal(err)
	}
	// Every tool it names has to exist.
	text := res.Messages[0].Content.(*mcp.TextContent).Text
	for _, tool := range []string{"list_recent_changes", "find_broken_packages", "list_services", "run_doctor", "package_info"} {
		if !strings.Contains(text, tool) || !f.perms.Allows(tool) || !strings.Contains(toolNames(t, connect(t, f)), tool) {
			t.Errorf("the prompt and the tools disagree on %s", tool)
		}
	}
	f.perms.Tools["list_recent_changes"] = false
	if _, err := connect(t, f).GetPrompt(ctx, &mcp.GetPromptParams{Name: "what_broke"}); err == nil {
		t.Error("offered with list_recent_changes off")
	}
}

func TestReinstallSeveral(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	got, isErr := call(t, c, "reinstall", map[string]any{"packages": []map[string]any{{"name": "ffmpeg"}, {"name": "x265"}}})
	if isErr || f.last.Action != "reinstall" || len(f.last.List()) != 2 {
		t.Errorf("got %s, %v, sent %+v", got, isErr, f.last)
	}
}

func TestOldSwitchDoesntAllowNewChanges(t *testing.T) {
	path := filepath.Join(t.TempDir(), "a.json")
	if err := os.WriteFile(path, []byte(`{"allowChanges":true}`), 0o600); err != nil {
		t.Fatal(err)
	}
	p := LoadPermissions(path)
	if !p.Allows("install") || p.Allows("reinstall") || p.Allows(RestartService) {
		t.Errorf("got %+v", p)
	}
}
