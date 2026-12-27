package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/assistant"
	"mead/internal/store"
)

// copyProgram puts a copy of a built test program in dir.
func copyProgram(t *testing.T, src, dir, name string) string {
	t.Helper()
	data, err := os.ReadFile(src)
	if err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(dir, name)
	if err := os.WriteFile(p, data, 0o755); err != nil {
		t.Fatal(err)
	}
	return p
}

func ids(list []assistant.Agent) string {
	out := []string{}
	for _, a := range list {
		out = append(out, a.ID+":"+a.Source)
	}
	return strings.Join(out, ",")
}

func TestSaveAssistantChecksThenListsEditsAndRemoves(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	a := e.app
	prog := copyProgram(t, fakeAgentBin, e.agents, "my-assistant")

	res, err := a.SaveAssistant(store.CustomAgent{Name: "  My assistant ", Command: "my-assistant", Args: []string{" --acp ", ""}, Env: map[string]string{"FOO": "bar", "": ""}}, false)
	if err != nil || !res.Saved || res.ID != "custom-my-assistant" || !res.Check.OK || res.Check.Name != "Fake Agent" {
		t.Fatalf("save = %+v, %v", res, err)
	}
	saved := a.CustomAssistants()
	if len(saved) != 1 || saved[0].Name != "My assistant" || len(saved[0].Args) != 1 || saved[0].Args[0] != "--acp" || len(saved[0].Env) != 1 {
		t.Fatalf("stored = %+v", saved)
	}
	// Listed after the ones found, and its path is resolved.
	list := a.AssistantAgents()
	if ids(list) != "claude:,custom-my-assistant:custom" || list[1].Path != prog {
		t.Fatalf("agents = %+v", list)
	}
	// A second one with the same name gets its own ID.
	res2, _ := a.SaveAssistant(store.CustomAgent{Name: "My assistant", Command: prog}, false)
	if !res2.Saved || res2.ID != "custom-my-assistant-2" {
		t.Fatalf("second = %+v", res2)
	}
	// Editing keeps the ID.
	res3, err := a.SaveAssistant(store.CustomAgent{ID: res.ID, Name: "Renamed", Command: prog}, false)
	if err != nil || !res3.Saved || res3.ID != res.ID {
		t.Fatalf("edit = %+v, %v", res3, err)
	}
	if got := a.CustomAssistants(); len(got) != 2 || got[0].Name != "Renamed" {
		t.Fatalf("after edit = %+v", got)
	}
	// It can be chosen and chatted with.
	if err := a.SetChatSettings(ChatSettings{Enabled: true, Agent: res.ID}); err != nil {
		t.Fatal(err)
	}
	if err := a.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	if c := e.send(t, "hello"); chatText(c) == "" {
		t.Errorf("reply = %q", chatText(c))
	}
	// Removing the one in use stops the chat and clears the choice.
	if err := a.RemoveAssistant(res.ID); err != nil {
		t.Fatal(err)
	}
	if c := a.AssistantChat(); c.State != assistant.StateOff {
		t.Errorf("state after remove = %s", c.State)
	}
	if s := a.ChatSettings(); !s.Enabled || s.Agent != "" {
		t.Errorf("settings = %+v", s)
	}
	if got := a.CustomAssistants(); len(got) != 1 || got[0].ID != "custom-my-assistant-2" {
		t.Errorf("after remove = %+v", got)
	}
	if err := a.RemoveAssistant("claude"); err == nil {
		t.Error("removed a detected assistant")
	}
	if err := a.RemoveAssistant("custom-nothing"); err != nil {
		t.Errorf("removing an unknown one: %v", err)
	}
}

func TestSaveAssistantFailedChecksSaveNothingUnlessForced(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	a := e.app
	res, err := a.SaveAssistant(store.CustomAgent{Name: "Ghost", Command: "no-such-program"}, false)
	if err != nil || res.Saved || res.Check.Reason != assistant.ReasonNotFound {
		t.Fatalf("save = %+v, %v", res, err)
	}
	if len(a.CustomAssistants()) != 0 {
		t.Error("saved a program that was not found")
	}
	// The user can keep it anyway, for a program they will install later.
	res, err = a.SaveAssistant(store.CustomAgent{Name: "Ghost", Command: "no-such-program"}, true)
	if err != nil || !res.Saved || res.Check.OK {
		t.Fatalf("forced = %+v, %v", res, err)
	}
	if got := a.AssistantAgents(); ids(got) != "claude:,custom-ghost:custom" || got[1].Path != "no-such-program" {
		t.Errorf("agents = %+v", got)
	}
	// Starting it says why it can't run.
	if err := a.SetChatSettings(ChatSettings{Enabled: true, Agent: "custom-ghost"}); err != nil {
		t.Fatal(err)
	}
	if err := a.AssistantStart(""); err == nil {
		t.Error("started a program that is not there")
	}
}

func TestSaveAssistantKeepsOneThatNeedsSigningIn(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	t.Setenv("FAKEAGENT_AUTH", "1")
	copyProgram(t, fakeAgentBin, e.agents, "needs-login")
	res, err := e.app.SaveAssistant(store.CustomAgent{Name: "Login", Command: "needs-login"}, false)
	if err != nil || !res.Saved || res.Check.Reason != assistant.ReasonSignIn || !res.Check.OK {
		t.Fatalf("save = %+v, %v", res, err)
	}
}

func TestCheckAssistantSavesNothing(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	copyProgram(t, fakeAgentBin, e.agents, "tryme")
	r, err := e.app.CheckAssistant(store.CustomAgent{Name: "Try", Command: "tryme"})
	if err != nil || !r.OK {
		t.Fatalf("check = %+v, %v", r, err)
	}
	if len(e.app.CustomAssistants()) != 0 {
		t.Error("a check saved the assistant")
	}
}

func TestSaveAssistantRejectsBadInput(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	long := strings.Repeat("x", 61)
	for name, c := range map[string]store.CustomAgent{
		"no name":    {Command: "x"},
		"no command": {Name: "x", Command: "  "},
		"long name":  {Name: long, Command: "x"},
		"bad env":    {Name: "x", Command: "x", Env: map[string]string{"A=B": "1"}},
	} {
		if _, err := e.app.SaveAssistant(c, true); err == nil {
			t.Errorf("%s: saved", name)
		}
		if _, err := e.app.CheckAssistant(c); err == nil {
			t.Errorf("%s: checked", name)
		}
	}
	if len(e.app.CustomAssistants()) != 0 {
		t.Error("saved bad input")
	}
}

func TestNewCustomIDs(t *testing.T) {
	existing := []store.CustomAgent{{ID: "custom-a-b"}, {ID: "custom-a-b-2"}}
	for in, want := range map[string]string{"A  B": "custom-a-b-3", "Zed's Claude!": "custom-zed-s-claude", "???": "custom-assistant", "Ünï": "custom-n"} {
		if got := newCustomID(in, existing); got != want {
			t.Errorf("%q = %q, want %q", in, got, want)
		}
	}
}

func TestChatListsAgentsFromZedWithTheirSource(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	home := e.app.chat.home()
	dir := filepath.Join(home, "Library", "Application Support", "Zed", "external_agents", "registry", "gemini", "v_1.0.0_a_b")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	copyProgram(t, fakeAgentBin, dir, "gemini")
	if got := ids(e.app.AssistantAgents()); got != "claude:,zed-gemini:zed" {
		t.Fatalf("agents = %s", got)
	}
	// The copy Zed downloaded can be chatted with.
	if err := e.app.SetChatSettings(ChatSettings{Enabled: true, Agent: "zed-gemini"}); err != nil {
		t.Fatal(err)
	}
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
}

func TestInstallAssistantIsANormalInstallAndOnlyLogsInDryRun(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	opts := e.app.AssistantInstallOptions()
	if len(opts) != 2 || opts[0].Formula != "gemini-cli" || opts[1].Formula != "opencode" {
		t.Fatalf("options = %+v", opts)
	}
	opts[0].Formula = "changed"
	if e.app.AssistantInstallOptions()[0].Formula != "gemini-cli" {
		t.Error("the list can be changed by the caller")
	}
	e.app.InstallAssistant("gemini")
	e.jobs.wait(t, 1)
	if out := e.jobs.joined(); !strings.Contains(out, "dry run: would run") || !strings.Contains(out, "install gemini-cli") {
		t.Errorf("job output = %q", out)
	}
	if _, err := os.Stat(e.marker); err == nil {
		t.Error("brew was run in dry run")
	}
	e.app.InstallAssistant("nope")
	e.jobs.wait(t, 2)
	e.jobs.mu.Lock()
	defer e.jobs.mu.Unlock()
	if last := e.jobs.done[len(e.jobs.done)-1]; last.Success || !strings.Contains(last.Error, "doesn't know an assistant called") {
		t.Errorf("last job = %+v", last)
	}
}

// A test build must never find an agent that is really installed: the PATH,
// Homebrew's folder, the home folder and Zed's are not searched when
// MEAD_ASSISTANT_DIRS is set, or in dry run.
func TestDetectionIsIsolatedInDryRunAndByEnv(t *testing.T) {
	fake := t.TempDir()
	copyProgram(t, fakeAgentBin, fake, "claude-agent-acp")
	home := t.TempDir()
	zed := filepath.Join(home, "Library", "Application Support", "Zed", "external_agents", "registry", "gemini", "v_1.0.0_a_b")
	os.MkdirAll(zed, 0o755)
	copyProgram(t, fakeAgentBin, zed, "gemini")
	t.Setenv("HOME", home)
	t.Setenv("PATH", fake) // the PATH would find it

	a := &App{store: store.NewInMemory()}
	t.Setenv("MEAD_DRY_RUN", "1")
	os.Unsetenv(assistant.DirsEnv)
	if got := a.AssistantAgents(); len(got) != 0 {
		t.Errorf("dry run found %+v", got)
	}
	b := &App{store: store.NewInMemory()}
	t.Setenv(assistant.DirsEnv, fake)
	if got := ids(b.AssistantAgents()); got != "claude:" {
		t.Errorf("override found %s (Zed's copy and the PATH must not count)", got)
	}
}
