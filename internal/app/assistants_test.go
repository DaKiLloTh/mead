package app

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"mead/internal/approve"
	"mead/internal/jobs"
	"mead/internal/mcpserver"
	"mead/internal/store"
)

func TestMCPCommand(t *testing.T) {
	if got := mcpCommand("/Applications/mead.app/Contents/MacOS/mead"); got != "/Applications/mead.app/Contents/MacOS/mead --mcp" {
		t.Errorf("mcpCommand = %q", got)
	}
	if got := mcpCommand("/Users/x/My Apps/mead.app/Contents/MacOS/mead"); got != "'/Users/x/My Apps/mead.app/Contents/MacOS/mead' --mcp" {
		t.Errorf("mcpCommand with a space = %q", got)
	}
	if got := mcpCommand("/a/it's/mead"); got != `'/a/it'\''s/mead' --mcp` {
		t.Errorf("mcpCommand with a quote = %q", got)
	}
}

func TestAssistantSetup(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", "")
	a := &App{}
	s := a.AssistantSetup()
	if !strings.HasSuffix(s.Command, " --mcp") || s.Permissions.Allows("install") || !s.Permissions.Allows("search") || len(s.ReadTools) == 0 || len(s.ChangeTools) != len(mcpserver.ChangeTools) {
		t.Errorf("AssistantSetup = %+v", s)
	}
	if err := a.SetAssistantPermissions(mcpserver.Permissions{Enabled: true, Tools: map[string]bool{"install": true}}); err != nil {
		t.Fatal(err)
	}
	if p := a.AssistantSetup().Permissions; !p.Allows("install") || p.ShareNotes {
		t.Errorf("saved = %+v", p)
	}
	if err := a.SetAssistantPermissions(mcpserver.Permissions{}); err != nil {
		t.Fatal(err)
	}
	if p := a.AssistantSetup().Permissions; p.Allows("search") || p.Tools == nil {
		t.Errorf("all off = %+v", p)
	}
	if _, err := os.Stat(mcpserver.PermissionsFile()); err != nil {
		t.Error(err)
	}
}

// assistantEnv gives a test a throwaway home, a fake person and a fake brew.
type assistantEnv struct {
	tapped   bool
	failing  map[string]bool // jobs that fail, by their first argument
	taps     map[string]string
	app      *App
	approve  bool
	reasons  []string
	ran      [][]string
	titles   []string
	succeeds bool
}

func newAssistantEnv(t *testing.T, perms mcpserver.Permissions) *assistantEnv {
	t.Helper()
	t.Setenv("HOME", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", "")
	if err := mcpserver.SavePermissions(mcpserver.PermissionsFile(), perms); err != nil {
		t.Fatal(err)
	}
	e := &assistantEnv{app: &App{store: store.NewInMemory()}, approve: true, succeeds: true}
	realAsk, realStart, realTap, realReload, realTapped := approve.Ask, startAssistantJob, packageTap, userDataChanged, coreTapped
	t.Cleanup(func() { userDataChanged, coreTapped = realReload, realTapped })
	coreTapped = func(context.Context) (bool, error) { return e.tapped, nil }
	t.Cleanup(func() {
		approve.Ask, startAssistantJob, packageTap, lastRefusal = realAsk, realStart, realTap, time.Time{}
	})
	lastRefusal = time.Time{}
	packageTap = func(_ context.Context, name string, _ bool) (string, error) {
		if tap, ok := e.taps[name]; ok {
			return tap, nil
		}
		return "homebrew/core", nil
	}
	approve.Ask = func(reason string) (bool, error) {
		e.reasons = append(e.reasons, reason)
		return e.approve, nil
	}
	startAssistantJob = func(_ *App, title string, onDone func(bool), _ func(string), args ...string) {
		e.titles = append(e.titles, title)
		e.ran = append(e.ran, args)
		go onDone(e.succeeds && !e.failing[args[0]])
	}
	return e
}

func allowInstall() mcpserver.Permissions {
	p := mcpserver.DefaultPermissions()
	p.Tools["install"] = true
	return p
}

func TestAssistantChangeApproved(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "wget", Client: "Claude"})
	if !res.Done || !strings.Contains(res.Message, "approved") {
		t.Errorf("result = %+v", res)
	}
	if len(e.reasons) != 1 || e.reasons[0] != "install the formula wget, because Claude asked" {
		t.Errorf("prompt = %v", e.reasons)
	}
	if len(e.ran) != 1 || strings.Join(e.ran[0], " ") != "install wget" || e.titles[0] != "Install wget (asked by Claude)" {
		t.Errorf("ran %v as %v", e.ran, e.titles)
	}
	h := e.app.store.Snapshot().History
	if len(h) != 1 || h[0].Via != "Claude" || !h[0].Success || h[0].Name != "wget" {
		t.Errorf("history = %+v", h)
	}
}

func TestAssistantChangeDeclined(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	e.approve = false
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "wget", Client: ""})
	if res.Done || !strings.Contains(res.Message, "didn't approve") || len(e.ran) != 0 {
		t.Errorf("declined = %+v, ran %v", res, e.ran)
	}
	if !strings.Contains(e.reasons[0], "an AI assistant asked") {
		t.Errorf("prompt = %v", e.reasons)
	}
}

func TestAssistantChangeChecksSettingsBeforeAsking(t *testing.T) {
	e := newAssistantEnv(t, mcpserver.DefaultPermissions())
	for _, req := range []mcpserver.ChangeRequest{
		{Action: "install", Name: "wget"}, // install is off
		{Action: "untap", Name: "x"},      // not a change mead offers
	} {
		if res := e.app.assistantChange(context.Background(), req); res.Done {
			t.Errorf("%+v went through", req)
		}
	}
	e2 := newAssistantEnv(t, allowInstall())
	for _, req := range []mcpserver.ChangeRequest{
		{Action: "install", Name: "someone/tools/thing"}, // other taps are off
		{Action: "install", Name: "--force"},
	} {
		if res := e2.app.assistantChange(context.Background(), req); res.Done {
			t.Errorf("%+v went through", req)
		}
	}
	if len(e.reasons)+len(e2.reasons) != 0 {
		t.Errorf("asked the person about requests that weren't allowed: %v %v", e.reasons, e2.reasons)
	}
}

func TestAssistantChangeFails(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	e.succeeds = false
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "wget", Client: "Claude"})
	if res.Done || !strings.Contains(res.Message, "couldn't install") {
		t.Errorf("failed = %+v", res)
	}
	if h := e.app.store.Snapshot().History; len(h) != 1 || h[0].Success {
		t.Errorf("history = %+v", h)
	}
}

func TestAssistantChangeWhenThePromptCantShow(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	approve.Ask = func(string) (bool, error) { return false, approve.ErrUnavailable }
	if res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "wget"}); res.Done || len(e.ran) != 0 {
		t.Errorf("no prompt = %+v", res)
	}
}

func TestAssistantChangeWhenMeadQuits(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	startAssistantJob = func(*App, string, func(bool), func(string), ...string) {} // never finishes
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if res := e.app.assistantChange(ctx, mcpserver.ChangeRequest{Action: "install", Name: "wget"}); res.Done || !strings.Contains(res.Message, "quit") {
		t.Errorf("quit = %+v", res)
	}
}

func TestAssistantChangeArgs(t *testing.T) {
	for _, tc := range []struct {
		action, name string
		cask         bool
		dir          string
		want         string
	}{
		{"install", "jq", false, "~/Applications", "install jq"},
		{"install", "firefox", true, "~/Applications", "install --cask --appdir=~/Applications firefox"},
		{"upgrade", "firefox", true, "", "upgrade --cask firefox"},
		{"uninstall", "firefox", true, "~/Applications", "uninstall --cask firefox"},
		{"reinstall", "firefox", true, "~/Applications", "reinstall --cask --appdir=~/Applications firefox"},
		{"reinstall", "jq", false, "", "reinstall jq"},
		{"restart_service", "redis", false, "~/Applications", "services restart redis"},
	} {
		got, err := assistantChangeArgs(tc.action, tc.name, tc.cask, tc.dir)
		if err != nil || strings.Join(got, " ") != tc.want {
			t.Errorf("assistantChangeArgs(%s %s) = %v, %v", tc.action, tc.name, got, err)
		}
	}
	if approvalReason(mcpserver.ChangeRequest{Action: "uninstall", Client: "Cursor"}, []mcpserver.PackageRef{{Name: "firefox", Cask: true, Tap: "homebrew/cask"}}) != "uninstall the app firefox, because Cursor asked" {
		t.Error("approvalReason for a cask")
	}
}

func TestSameProgram(t *testing.T) {
	self, _ := os.Executable()
	if !sameProgram(self, self) || sameProgram(self, "/bin/ls") || sameProgram("", self) || sameProgram("/nope", "/nope") {
		t.Error("sameProgram")
	}
}

// The whole path: mead --mcp's socket client, the app's server, the peer
// check against this program, the settings, the prompt and the job.
func TestAssistantBridgeEndToEnd(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	dir, _ := os.MkdirTemp("/tmp", "mead")
	t.Cleanup(func() { os.RemoveAll(dir) })
	t.Setenv("HOME", dir)
	_ = mcpserver.SavePermissions(mcpserver.PermissionsFile(), allowInstall())
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	e.app.startAssistantBridge(ctx)
	res, err := mcpserver.SendChange(ctx, mcpserver.SocketPath(), mcpserver.ChangeRequest{Action: "install", Name: "wget", Client: "Claude"})
	if err != nil || !res.Done || len(e.ran) != 1 {
		t.Errorf("end to end = %+v, %v, ran %v", res, err, e.ran)
	}
	// A second app can't take over the socket.
	e.app.startAssistantBridge(ctx)
}

func TestAssistantInstallsAListWithOneApproval(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	req := mcpserver.ChangeRequest{Action: "install", Client: "Claude", Packages: []mcpserver.PackageRef{{Name: "node"}, {Name: "docker-desktop", Cask: true}, {Name: "jq"}, {Name: "jq"}}}
	res := e.app.assistantChange(context.Background(), req)
	if !res.Done || !strings.Contains(res.Message, "node, docker-desktop and jq") {
		t.Errorf("result = %+v", res)
	}
	if len(e.reasons) != 1 || e.reasons[0] != "install 3 packages, because Claude asked: node, docker-desktop (app) and jq" {
		t.Errorf("prompt = %v", e.reasons)
	}
	if len(e.ran) != 3 || strings.Join(e.ran[0], " ") != "install node" || e.ran[1][1] != "--cask" {
		t.Errorf("ran %v", e.ran)
	}
	if h := e.app.store.Snapshot().History; len(h) != 3 {
		t.Errorf("history = %+v", h)
	}
}

func TestAssistantListStopsAtAFailure(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	startAssistantJob = func(_ *App, title string, onDone func(bool), _ func(string), args ...string) {
		e.ran = append(e.ran, args)
		go onDone(args[len(args)-1] != "bad")
	}
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Client: "Claude", Packages: []mcpserver.PackageRef{{Name: "a"}, {Name: "bad"}, {Name: "c"}}})
	if res.Done || len(e.ran) != 2 || !strings.Contains(res.Message, "couldn't install bad") || !strings.Contains(res.Message, "Done before that: a.") || !strings.Contains(res.Message, "Not tried: c.") {
		t.Errorf("result = %+v, ran %v", res, e.ran)
	}
}

func TestAssistantListIsCheckedBeforeAsking(t *testing.T) {
	list := func(names ...string) []mcpserver.PackageRef {
		out := []mcpserver.PackageRef{}
		for _, n := range names {
			out = append(out, mcpserver.PackageRef{Name: n})
		}
		return out
	}
	for name, pkgs := range map[string][]mcpserver.PackageRef{
		"too many":    list("a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k"),
		"other taps":  list("jq", "evil/tap/x"),
		"a flag":      list("jq", "--force"),
		"a new line":  list("jq", "x\nnothing"),
		"long to see": list(strings.Repeat("a", 200), strings.Repeat("b", 200)),
	} {
		e := newAssistantEnv(t, allowInstall())
		res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Client: "Claude", Packages: pkgs})
		if res.Done || len(e.reasons) != 0 || len(e.ran) != 0 {
			t.Errorf("%s: %+v, asked %v, ran %v", name, res, e.reasons, e.ran)
		}
	}
}

func TestAssistantRestartsAService(t *testing.T) {
	p := mcpserver.DefaultPermissions()
	p.Tools[mcpserver.RestartService] = true
	e := newAssistantEnv(t, p)
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.RestartService, Name: "redis", Client: "Claude"})
	if !res.Done || !strings.Contains(res.Message, "mead did restart redis") {
		t.Errorf("result = %+v", res)
	}
	// Homebrew also registers it to start at login, so the prompt says so.
	if len(e.reasons) != 1 || e.reasons[0] != "restart the service redis and have it start at login, because Claude asked" {
		t.Errorf("prompt = %v", e.reasons)
	}
	if strings.Join(e.ran[0], " ") != "services restart redis" || e.titles[0] != "Restart redis (asked by Claude)" {
		t.Errorf("ran %v as %v", e.ran, e.titles)
	}
	if h := e.app.store.Snapshot().History; len(h) != 1 || h[0].Action != "restart" || h[0].Via != "Claude" {
		t.Errorf("history = %+v", h)
	}
	for name, req := range map[string]mcpserver.ChangeRequest{
		"two at once":   {Action: mcpserver.RestartService, Packages: []mcpserver.PackageRef{{Name: "redis"}, {Name: "nginx"}}},
		"a flag":        {Action: mcpserver.RestartService, Name: "--all"},
		"not turned on": {Action: "reinstall", Name: "jq"},
	} {
		if res := e.app.assistantChange(context.Background(), req); res.Done || len(e.reasons) != 1 || len(e.ran) != 1 {
			t.Errorf("%s: %+v, asked %v", name, res, e.reasons)
		}
	}
}

func TestAssistantChangeNamesOtherTaps(t *testing.T) {
	p := allowInstall()
	e := newAssistantEnv(t, p)
	e.taps = map[string]string{"mead": "dakilloth/mead", "gone": ""}
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "mead", Cask: true, Client: "Claude"})
	if res.Done || !strings.Contains(res.Message, "dakilloth/mead") || len(e.reasons) != 0 {
		t.Errorf("a short name from another tap = %+v, asked %v", res, e.reasons)
	}

	p.OtherTaps = true
	e = newAssistantEnv(t, p)
	e.taps = map[string]string{"mead": "dakilloth/mead"}
	e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "mead", Cask: true, Client: "Claude"})
	e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Client: "Claude",
		Packages: []mcpserver.PackageRef{{Name: "wget"}, {Name: "mead", Cask: true}, {Name: "dakilloth/mead/mead", Cask: true}}})
	want := []string{
		"install the app mead from dakilloth/mead, because Claude asked",
		"install 3 packages, because Claude asked: wget, mead from dakilloth/mead (app) and dakilloth/mead/mead (app)",
	}
	if strings.Join(e.reasons, "|") != strings.Join(want, "|") {
		t.Errorf("prompts = %q", e.reasons)
	}

	e = newAssistantEnv(t, allowInstall())
	packageTap = func(context.Context, string, bool) (string, error) { return "", errors.New("no such formula") }
	if res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "nope"}); res.Done || !strings.Contains(res.Message, "couldn't find nope") {
		t.Errorf("unknown package = %+v", res)
	}
}

func TestAssistantPausesAfterARefusal(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	e.approve = false
	install := mcpserver.ChangeRequest{Action: "install", Name: "wget", Client: "Claude"}
	e.app.assistantChange(context.Background(), install)
	e.approve = true
	res := e.app.assistantChange(context.Background(), install)
	if res.Done || !strings.Contains(res.Message, "a moment ago") || len(e.reasons) != 1 {
		t.Errorf("asked again straight after a no: %+v, %v", res, e.reasons)
	}
	lastRefusal = time.Now().Add(-refusalPause)
	if res := e.app.assistantChange(context.Background(), install); !res.Done {
		t.Errorf("still paused after the pause: %+v", res)
	}
}

func TestAssistantDownloadsAnAppToCheck(t *testing.T) {
	e := newAssistantEnv(t, mcpserver.DefaultPermissions())
	dl := mcpserver.ChangeRequest{Action: mcpserver.Download, Name: "firefox", Cask: true, Client: "Claude"}
	res := e.app.assistantChange(context.Background(), dl)
	if !res.Done || len(e.ran) != 1 || strings.Join(e.ran[0], " ") != "fetch --cask firefox" {
		t.Errorf("download = %+v, ran %v", res, e.ran)
	}
	if e.reasons[0] != "download the app firefox to check its signature, without installing it, because Claude asked" {
		t.Errorf("prompt = %q", e.reasons[0])
	}
	for _, req := range []mcpserver.ChangeRequest{
		{Action: mcpserver.Download, Name: "wget"},
		{Action: mcpserver.Download, Packages: []mcpserver.PackageRef{{Name: "a", Cask: true}, {Name: "b", Cask: true}}},
	} {
		if res := e.app.assistantChange(context.Background(), req); res.Done {
			t.Errorf("%+v was allowed", req)
		}
	}
	p := mcpserver.DefaultPermissions()
	p.Tools["check_app_signature"] = false
	e = newAssistantEnv(t, p)
	if res := e.app.assistantChange(context.Background(), dl); res.Done || !strings.Contains(res.Message, "check apps") || len(e.reasons) != 0 {
		t.Errorf("with checking off = %+v", res)
	}
}

func TestAssistantActivity(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	if err := mcpserver.RecordActivity(mcpserver.ActivityFile(), mcpserver.Activity{Tool: "search", Outcome: mcpserver.Answered}); err != nil {
		t.Fatal(err)
	}
	if got := e.app.AssistantActivity(); len(got) != 1 || got[0].Tool != "search" {
		t.Errorf("activity = %+v", got)
	}
	if err := e.app.ClearAssistantActivity(); err != nil || len(e.app.AssistantActivity()) != 0 {
		t.Errorf("clear: %v", err)
	}
}

func allowData() mcpserver.Permissions {
	p := mcpserver.DefaultPermissions()
	for _, tool := range mcpserver.DataTools {
		p.Tools[tool] = true
	}
	return p
}

func TestAssistantChangesNotesAndTagsWithoutAsking(t *testing.T) {
	e := newAssistantEnv(t, allowData())
	reloads := 0
	real := userDataChanged
	userDataChanged = func() { reloads++ }
	t.Cleanup(func() { userDataChanged = real })
	ctx := context.Background()
	res := e.app.assistantChange(ctx, mcpserver.ChangeRequest{Action: mcpserver.SetNote, Name: "node", Note: "held back for work"})
	if !res.Done || res.Message != "mead saved the note on node." {
		t.Errorf("note = %+v", res)
	}
	res = e.app.assistantChange(ctx, mcpserver.ChangeRequest{Action: mcpserver.SetTags, Name: "docker", Cask: true, Tags: []string{"work", " work ", "containers"}})
	if !res.Done || res.Message != "mead set 2 tags on docker." {
		t.Errorf("tags = %+v", res)
	}
	data := e.app.store.Snapshot()
	if data.Notes["formula:node"] != "held back for work" || strings.Join(data.Tags["cask:docker"], ",") != "work,containers" {
		t.Errorf("saved %v %v", data.Notes, data.Tags)
	}
	if res := e.app.assistantChange(ctx, mcpserver.ChangeRequest{Action: mcpserver.SetNote, Name: "node"}); res.Message != "mead removed the note on node." {
		t.Errorf("empty note = %+v", res)
	}
	if len(e.reasons) != 0 || reloads != 3 {
		t.Errorf("asked %v, reloaded %d times", e.reasons, reloads)
	}
}

func TestAssistantSnoozesWithApproval(t *testing.T) {
	e := newAssistantEnv(t, allowData())
	userDataChanged = func() {}
	ctx := context.Background()
	res := e.app.assistantChange(ctx, mcpserver.ChangeRequest{Action: mcpserver.Snooze, Name: "docker", Cask: true, Days: 7, Client: "Claude"})
	if !res.Done || !e.app.store.IsSnoozed("docker", true) || !strings.Contains(res.Message, time.Now().AddDate(0, 0, 7).Format(time.DateOnly)) {
		t.Errorf("snooze = %+v", res)
	}
	if e.reasons[0] != "snooze updates to the app docker for 7 days, because Claude asked" {
		t.Errorf("prompt = %q", e.reasons[0])
	}
	res = e.app.assistantChange(ctx, mcpserver.ChangeRequest{Action: mcpserver.Unsnooze, Name: "docker", Cask: true, Client: "Claude"})
	if !res.Done || e.app.store.IsSnoozed("docker", true) || e.reasons[1] != "stop snoozing updates to the app docker, because Claude asked" {
		t.Errorf("unsnooze = %+v, %v", res, e.reasons)
	}
	e.approve = false
	res = e.app.assistantChange(ctx, mcpserver.ChangeRequest{Action: mcpserver.Snooze, Name: "node", Days: 3})
	if res.Done || e.app.store.IsSnoozed("node", false) || !strings.Contains(res.Message, "didn't approve") {
		t.Errorf("declined = %+v", res)
	}
	approve.Ask = func(string) (bool, error) { return false, errors.New("no Touch ID") }
	lastRefusal = time.Time{}
	if res := e.app.assistantChange(ctx, mcpserver.ChangeRequest{Action: mcpserver.Snooze, Name: "node", Days: 3}); res.Done || res.Message != "no Touch ID" {
		t.Errorf("prompt failed = %+v", res)
	}
}

func TestAssistantDataChangesAreChecked(t *testing.T) {
	p := allowData()
	p.ShareNotes = false
	e := newAssistantEnv(t, p)
	userDataChanged = func() {}
	for _, req := range []mcpserver.ChangeRequest{
		{Action: mcpserver.SetNote, Name: "node", Note: "x"},
		{Action: mcpserver.Snooze, Name: "node", Days: 0},
		{Action: mcpserver.Snooze, Name: "node", Days: 400},
		{Action: mcpserver.SetTags, Name: "node", Packages: []mcpserver.PackageRef{{Name: "a"}}},
		{Action: mcpserver.Unsnooze, Name: "--force"},
		{Action: mcpserver.Unsnooze, Name: "someone/tap/thing"},
	} {
		if res := e.app.assistantChange(context.Background(), req); res.Done {
			t.Errorf("%+v was allowed", req)
		}
	}
	e = newAssistantEnv(t, allowData())
	for _, req := range []mcpserver.ChangeRequest{
		{Action: mcpserver.SetNote, Name: "node", Note: strings.Repeat("a", 2001)},
		{Action: mcpserver.SetTags, Name: "node", Tags: make([]string, 21)},
		{Action: mcpserver.SetTags, Name: "node", Tags: []string{strings.Repeat("a", 41)}},
		{Action: mcpserver.SetTags, Name: "node", Tags: []string{" "}},
	} {
		if res := e.app.assistantChange(context.Background(), req); res.Done {
			t.Errorf("%+v was allowed", req)
		}
	}
	if len(e.reasons) != 0 {
		t.Errorf("asked %v", e.reasons)
	}
	off := newAssistantEnv(t, mcpserver.DefaultPermissions())
	if res := off.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.SetNote, Name: "node", Note: "x"}); res.Done || !strings.Contains(res.Message, "Settings") {
		t.Errorf("with the switch off = %+v", res)
	}
}

func allowVersions() mcpserver.Permissions {
	p := mcpserver.DefaultPermissions()
	p.Tools[mcpserver.InstallVersion] = true
	return p
}

func TestAssistantInstallsAnOlderVersion(t *testing.T) {
	e := newAssistantEnv(t, allowVersions())
	req := mcpserver.ChangeRequest{Action: mcpserver.InstallVersion, Name: "jq", Version: "1.7", Client: "Claude"}
	res := e.app.assistantChange(context.Background(), req)
	if !res.Done || !strings.Contains(res.Message, "jq@1.7") {
		t.Errorf("result = %+v", res)
	}
	if e.reasons[0] != "download Homebrew's history (about 1 GB) and build jq 1.7 from source, as jq@1.7, because Claude asked" {
		t.Errorf("prompt = %q", e.reasons[0])
	}
	var ran []string
	for _, args := range e.ran {
		ran = append(ran, strings.Join(args, " "))
	}
	if strings.Join(ran, "|") != "tap --force homebrew/core|version-install jq 1.7|untap homebrew/core" {
		t.Errorf("ran %v", ran)
	}
	h := e.app.store.Snapshot().History
	if len(h) != 1 || h[0].Action != "install" || h[0].Name != "jq@1.7" || h[0].Via != "Claude" {
		t.Errorf("history = %+v", h)
	}

	e = newAssistantEnv(t, allowVersions())
	e.tapped = true
	e.app.assistantChange(context.Background(), req)
	if len(e.ran) != 1 || e.reasons[0] != "build jq 1.7 from source, as jq@1.7, because Claude asked" {
		t.Errorf("with the history already there: ran %v, asked %v", e.ran, e.reasons)
	}
}

func TestAssistantOlderVersionFailures(t *testing.T) {
	ctx := context.Background()
	req := mcpserver.ChangeRequest{Action: mcpserver.InstallVersion, Name: "jq", Version: "1.7"}

	e := newAssistantEnv(t, allowVersions())
	e.failing = map[string]bool{"tap": true}
	if res := e.app.assistantChange(ctx, req); res.Done || !strings.Contains(res.Message, "history") || len(e.ran) != 1 {
		t.Errorf("history failed = %+v, ran %v", res, e.ran)
	}
	e = newAssistantEnv(t, allowVersions())
	e.failing = map[string]bool{"version-install": true}
	if res := e.app.assistantChange(ctx, req); res.Done || !strings.Contains(res.Message, "couldn't build jq@1.7") || len(e.ran) != 3 {
		t.Errorf("build failed = %+v, ran %v (the history should still be removed)", res, e.ran)
	}
	e = newAssistantEnv(t, allowVersions())
	e.approve = false
	if res := e.app.assistantChange(ctx, req); res.Done || len(e.ran) != 0 || !strings.Contains(res.Message, "didn't approve") {
		t.Errorf("declined = %+v", res)
	}

	e = newAssistantEnv(t, allowVersions())
	e.taps = map[string]string{"mead": "dakilloth/mead"}
	for _, bad := range []mcpserver.ChangeRequest{
		{Action: mcpserver.InstallVersion, Name: "jq", Version: "../1"},
		{Action: mcpserver.InstallVersion, Name: "node@20", Version: "20.1"},
		{Action: mcpserver.InstallVersion, Name: "mead", Version: "1.0"},
		{Action: mcpserver.InstallVersion, Name: "jq", Version: strings.Repeat("1", 200)},
	} {
		if res := e.app.assistantChange(ctx, bad); res.Done {
			t.Errorf("%+v was allowed", bad)
		}
	}
	coreTapped = func(context.Context) (bool, error) { return false, errors.New("brew broke") }
	if res := e.app.assistantChange(ctx, req); res.Message != "brew broke" {
		t.Errorf("tap check failed = %+v", res)
	}
	packageTap = func(context.Context, string, bool) (string, error) { return "", errors.New("no such formula") }
	if res := e.app.assistantChange(ctx, req); !strings.Contains(res.Message, "couldn't find jq") {
		t.Errorf("lookup failed = %+v", res)
	}
	if len(e.reasons) != 0 {
		t.Errorf("asked %v", e.reasons)
	}
	off := newAssistantEnv(t, mcpserver.DefaultPermissions())
	if res := off.app.assistantChange(ctx, req); res.Done || !strings.Contains(res.Message, "Settings") {
		t.Errorf("switch off = %+v", res)
	}
}

func TestAssistantOlderVersionWhenMeadQuits(t *testing.T) {
	e := newAssistantEnv(t, allowVersions())
	startAssistantJob = func(*App, string, func(bool), func(string), ...string) {}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if res := e.app.assistantChange(ctx, mcpserver.ChangeRequest{Action: mcpserver.InstallVersion, Name: "jq", Version: "1.7"}); !strings.Contains(res.Message, "quit") {
		t.Errorf("quit during the history = %+v", res)
	}
	e.tapped = true
	if res := e.app.assistantChange(ctx, mcpserver.ChangeRequest{Action: mcpserver.InstallVersion, Name: "jq", Version: "1.7"}); !strings.Contains(res.Message, "quit") {
		t.Errorf("quit during the build = %+v", res)
	}
}

func TestAssistantJobLogIsOffByDefault(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	e.app.jobs = jobs.NewManager()
	if res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog}); res.Done || res.Message == "" {
		t.Errorf("job_log answered without being turned on: %+v", res)
	}
	if setup := e.app.AssistantSetup(); setup.Permissions.Tools[mcpserver.JobLog] {
		t.Error("Settings shows job_log on for a user who never turned it on")
	}
}

func TestAssistantJobLogFailedOnlySearchesEveryKeptJob(t *testing.T) {
	p := allowInstall()
	p.Tools[mcpserver.JobLog] = true
	e := newAssistantEnv(t, p)
	e.app.jobs = jobs.NewManager()
	l := e.app.jobs.Log()
	// The only failures are older than the last three jobs.
	for i, ok := range []bool{false, false, true, true, true, true} {
		id := fmt.Sprintf("j%d", i)
		l.Record("job:start", jobs.StartEvent{ID: id, Title: "Job " + id})
		l.Record("job:done", jobs.DoneEvent{ID: id, Success: ok, ExitCode: 1})
	}
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog, FailedOnly: true})
	if len(res.Jobs) != 2 || res.Jobs[0].Title != "Job j1" || res.Jobs[1].Title != "Job j0" {
		t.Errorf("failed only: %+v", res.Jobs)
	}
	res = e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog, FailedOnly: true, Count: 1})
	if len(res.Jobs) != 1 || res.Jobs[0].Title != "Job j1" {
		t.Errorf("count 1: %+v", res.Jobs)
	}
	// Without the filter, only the last three show, and none of them failed.
	res = e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog})
	if len(res.Jobs) != 3 || res.Jobs[0].Status != "succeeded" {
		t.Errorf("without the filter: %+v", res.Jobs)
	}
}

func TestAssistantJobLogCleansOutput(t *testing.T) {
	p := allowInstall()
	p.Tools[mcpserver.JobLog] = true
	e := newAssistantEnv(t, p)
	e.app.jobs = jobs.NewManager()
	l := e.app.jobs.Log()
	l.Record("job:start", jobs.StartEvent{ID: "a", Title: "Job a"})
	l.Record("job:output", jobs.OutputEvent{ID: "a", Line: "\x1b[31mfetch https://bob:hunter2@example.com/x ghp_abcdefghijklmnopqrstuvwxyz0123456789\x1b[0m\x07"})
	l.Record("job:done", jobs.DoneEvent{ID: "a", Success: false, ExitCode: 1})
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog})
	if !res.Done || len(res.Jobs) != 1 {
		t.Fatalf("result = %+v", res)
	}
	got := res.Jobs[0].Output[0]
	if strings.ContainsAny(got, "\x1b\x07") || strings.Contains(got, "hunter2") || strings.Contains(got, "ghp_") {
		t.Errorf("output not cleaned: %q", got)
	}
}

func TestAssistantJobLog(t *testing.T) {
	jobLogOn := allowInstall()
	jobLogOn.Tools[mcpserver.JobLog] = true
	e := newAssistantEnv(t, jobLogOn)
	e.app.jobs = jobs.NewManager()
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog})
	if !res.Done || len(res.Jobs) != 0 {
		t.Errorf("no jobs yet: %+v", res)
	}
	l := e.app.jobs.Log()
	for _, id := range []string{"a", "b", "c", "d"} {
		l.Record("job:start", jobs.StartEvent{ID: id, Title: "Job " + id})
		l.Record("job:output", jobs.OutputEvent{ID: id, Line: "out " + id})
		l.Record("job:done", jobs.DoneEvent{ID: id, Success: id != "d", ExitCode: 1})
	}
	res = e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog, Count: 2})
	if len(res.Jobs) != 2 || res.Jobs[0].Title != "Job d" || res.Jobs[0].Status != "failed" || res.Jobs[0].Output[0] != "out d" {
		t.Errorf("newest two: %+v", res.Jobs)
	}
	if res = e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog, Count: 99}); len(res.Jobs) != 4 {
		t.Errorf("a big count is capped at 10, so all 4 show: got %d", len(res.Jobs))
	}
	// It asks for no approval, even right after a refusal.
	lastRefusal = time.Now()
	if res = e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog}); !res.Done || len(e.reasons) != 0 {
		t.Errorf("after a refusal: %+v, asked %v", res, e.reasons)
	}
	// And it follows the switch in Settings.
	p := allowInstall()
	p.Tools[mcpserver.JobLog] = false
	if err := mcpserver.SavePermissions(mcpserver.PermissionsFile(), p); err != nil {
		t.Fatal(err)
	}
	if res = e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog}); res.Done || res.Message == "" {
		t.Errorf("turned off: %+v", res)
	}
}

func TestAssistantSetupWarnsAboutHomebrewServer(t *testing.T) {
	newAssistantEnv(t, mcpserver.DefaultPermissions())
	home, _ := os.UserHomeDir()
	if got := (&App{}).AssistantSetup().HomebrewServer; len(got) != 0 {
		t.Errorf("nothing set up: %v", got)
	}
	path := filepath.Join(home, ".cursor", "mcp.json")
	_ = os.MkdirAll(filepath.Dir(path), 0o755)
	_ = os.WriteFile(path, []byte(`{"mcpServers":{"h":{"command":"brew","args":["mcp-server"]}}}`), 0o600)
	if got := (&App{}).AssistantSetup().HomebrewServer; len(got) != 1 || got[0] != "Cursor" {
		t.Errorf("got %v", got)
	}
}

// An assistant's upgrade of a formula notes its versions, so History can undo it.
func TestAssistantUpgradeRecordsVersions(t *testing.T) {
	perms := allowInstall()
	perms.Tools["upgrade"] = true
	e := newAssistantEnv(t, perms)
	m := map[string]string{"jq": "1.7"}
	real := installedVersions
	installedVersions = func(_ context.Context, names []string) (map[string]string, error) {
		out := map[string]string{}
		for _, n := range names {
			if v, ok := m[n]; ok {
				out[n] = v
			}
		}
		return out, nil
	}
	t.Cleanup(func() { installedVersions = real })
	startAssistantJob = func(_ *App, _ string, onDone func(bool), _ func(string), _ ...string) {
		m["jq"] = "1.8"
		onDone(true)
	}
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "upgrade", Name: "jq", Client: "Claude"})
	if !res.Done {
		t.Fatalf("res = %+v", res)
	}
	h := e.app.store.Snapshot().History
	if len(h) != 1 || h[0].From != "1.7" || h[0].To != "1.8" || h[0].Via != "Claude" || h[0].Action != "upgrade" {
		t.Errorf("history = %+v", h)
	}
}

func TestAssistantJobLogSaysWhatARunningJobIsWaitingOn(t *testing.T) {
	p := allowInstall()
	p.Tools[mcpserver.JobLog] = true
	e := newAssistantEnv(t, p)
	e.app.jobs = jobs.NewManager()
	l := e.app.jobs.Log()
	l.Record("job:start", jobs.StartEvent{ID: "j", Title: "Upgrade some-app"})
	l.Record("job:waiting", jobs.WaitingEvent{ID: "j", Reason: jobs.WaitDiskImage})
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog})
	if len(res.Jobs) != 1 || !strings.Contains(res.Jobs[0].Waiting, "opening the disk image") {
		t.Fatalf("waiting: %+v", res.Jobs)
	}
	l.Record("job:waiting", jobs.WaitingEvent{ID: "j", Reason: ""})
	res = e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: mcpserver.JobLog})
	if res.Jobs[0].Waiting != "" {
		t.Errorf("no longer waiting, got %q", res.Jobs[0].Waiting)
	}
}

func TestAssistantChangeReturnsWhenTheUserCancelsTheQueuedJob(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	startAssistantJob = func(_ *App, _ string, _ func(bool), notRun func(string), _ ...string) {
		go notRun("Cancelled before it started.")
	}
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "wget", Client: "Claude"})
	if res.Done || !strings.Contains(res.Message, "cancelled it before it started") || strings.Contains(res.Message, "output is in mead") {
		t.Errorf("result = %+v", res)
	}
	if h := e.app.store.Snapshot().History; len(h) != 0 {
		t.Errorf("a job that never ran was recorded: %+v", h)
	}
	// With a list, the ones done before and not tried are named.
	n := 0
	startAssistantJob = func(_ *App, _ string, onDone func(bool), notRun func(string), _ ...string) {
		n++
		if n == 2 {
			go notRun("Cancelled before it started.")
			return
		}
		go onDone(true)
	}
	res = e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Client: "Claude", Packages: []mcpserver.PackageRef{{Name: "a"}, {Name: "b"}, {Name: "c"}}})
	if res.Done || !strings.Contains(res.Message, "before it started") || !strings.Contains(res.Message, "Done before that: a.") || !strings.Contains(res.Message, "Not tried: c.") {
		t.Errorf("list result = %+v", res)
	}
}

func TestStartAssistantJobReportsACancelledQueuedJob(t *testing.T) {
	dir := t.TempDir()
	brewPath := filepath.Join(dir, "brew")
	if err := os.WriteFile(brewPath, []byte("#!/bin/sh\nwhile [ ! -e \""+dir+"/go\" ]; do sleep 0.01; done\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	var jm *jobs.Manager
	jm = jobs.NewManagerWithTools(func() (string, error) { return brewPath, nil }, func() (string, error) { return "", os.ErrNotExist }, func(name string, data ...any) { jm.Log().Record(name, data...) })
	a := &App{jobs: jm, store: store.NewInMemory()}
	jm.Start("Install a", "install", "a")
	notRun := make(chan string, 1)
	startAssistantJob(a, "Install b", func(bool) { t.Error("onDone for a job that never ran") }, func(r string) { notRun <- r }, "install", "b")
	second := jm.Recent(1)[0].ID
	if !jm.Cancel(second) {
		t.Fatal("not cancelled")
	}
	select {
	case r := <-notRun:
		if r == "" {
			t.Error("no reason")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no call")
	}
	_ = os.WriteFile(filepath.Join(dir, "go"), nil, 0o644)
}
