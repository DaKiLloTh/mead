package app

import (
	"context"
	"errors"
	"log"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"mead/internal/approve"
	"mead/internal/assistant"
	"mead/internal/brew"
	"mead/internal/installpreview"
	"mead/internal/mcpserver"
	"mead/internal/projectscan"
	"mead/internal/security"
	"mead/internal/setupcheck"
	"mead/internal/store"
)

var fakeAgentBin string

// chatBackend is mead's real MCP server with only the Homebrew search faked.
// Changes go to the real bridge in the app under test.
type chatBackend struct {
	*mcpserver.Real
}

func (chatBackend) Search(_ context.Context, q string) ([]mcpserver.Package, error) {
	return []mcpserver.Package{{Name: q + "-found"}}, nil
}

func TestMain(m *testing.M) {
	// The fake agent starts "this program --mcp", as a real agent starts mead.
	if slices.Contains(os.Args[1:], mcpserver.Flag) {
		real := &mcpserver.Real{
			PermissionsPath: mcpserver.PermissionsFile(),
			Launch:          func() error { return os.ErrNotExist },
			// scan_project must not run the runner's own brew or reach the
			// network: that made the turn outlast the test's wait on Linux CI.
			ProjectSource: &projectscan.Source{
				Installed: func(context.Context) ([]brew.BrewPackage, error) { return nil, nil },
				Formulae:  func(context.Context) ([]string, error) { return []string{"node", "node@22"}, nil },
				Setup:     func(context.Context) setupcheck.Report { return setupcheck.Report{Prefix: "/opt/homebrew"} },
				Home:      "/Users/none",
				Find:      func(string, string) string { return "" },
				Exists:    func(string) bool { return false },
			},
			Previewer: &installpreview.Previewer{
				Brew: func(context.Context, ...string) (string, error) { return "", errors.New("no brew in tests") },
				Plan: func(context.Context, []string, []string) (brew.InstallPlan, error) {
					return brew.InstallPlan{}, errors.New("no brew in tests")
				},
				Scan:    func(context.Context, []brew.BrewPackage) ([]security.VulnResult, error) { return nil, nil },
				Lookups: func() bool { return false },
			},
		}
		if err := mcpserver.Run(context.Background(), chatBackend{real}, "test"); err != nil {
			log.Fatal(err)
		}
		return
	}
	dir, err := os.MkdirTemp("", "fakeagent")
	if err != nil {
		panic(err)
	}
	fakeAgentBin = filepath.Join(dir, "fake")
	if out, err := exec.Command("go", "build", "-o", fakeAgentBin, "../assistant/testdata/fakeagent").CombinedOutput(); err != nil {
		panic(string(out))
	}
	code := m.Run()
	os.RemoveAll(dir)
	os.Exit(code)
}

type chatEnv struct {
	app    *App
	jobs   *jobEvents
	marker string
	mu     sync.Mutex
	events []assistant.Event
	asked  []string
	agents string
}

// newChatEnv is an App on the real job code in dry run, the real bridge and
// the real MCP server, with the fake agent installed as Claude Code's adapter.
func newChatEnv(t *testing.T, perms mcpserver.Permissions) *chatEnv {
	t.Helper()
	t.Setenv("MEAD_DRY_RUN", "1")
	home, err := os.MkdirTemp("/tmp", "h") // short: unix socket paths are limited
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(home) })
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", "")
	if err := mcpserver.SavePermissions(mcpserver.PermissionsFile(), perms); err != nil {
		t.Fatal(err)
	}
	a, ev, marker := dryRunApp(t)
	e := &chatEnv{app: a, jobs: ev, marker: marker, agents: t.TempDir()}
	data, _ := os.ReadFile(fakeAgentBin)
	if err := os.WriteFile(filepath.Join(e.agents, "claude-agent-acp"), data, 0o755); err != nil {
		t.Fatal(err)
	}
	a.chat.dirs = func() []string { return []string{e.agents} }
	a.chat.home = func() string { return home }
	a.chat.dir = func() string { return filepath.Join(home, "work") }
	a.chat.emit = func(ev assistant.Event) { e.mu.Lock(); e.events = append(e.events, ev); e.mu.Unlock() }
	a.chat.mcp = func() assistant.MCPServer {
		exe, _ := os.Executable()
		return assistant.MCPServer{Name: "mead", Command: exe, Args: []string{mcpserver.Flag}}
	}
	realAsk, realTap := approve.Ask, packageTap
	t.Cleanup(func() { approve.Ask, packageTap, lastRefusal = realAsk, realTap, time.Time{} })
	lastRefusal = time.Time{}
	approve.Ask = func(reason string) (bool, error) {
		e.mu.Lock()
		e.asked = append(e.asked, reason)
		e.mu.Unlock()
		return true, nil
	}
	packageTap = func(context.Context, string, bool) (string, error) { return "homebrew/core", nil }
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	a.startAssistantBridge(ctx)
	deadline := time.Now().Add(3 * time.Second)
	for {
		if _, err := os.Stat(mcpserver.SocketPath()); err == nil || time.Now().After(deadline) {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Cleanup(a.chatManager().Stop)
	if err := a.store.SetAssistant(true, "claude"); err != nil {
		t.Fatal(err)
	}
	return e
}

func (e *chatEnv) send(t *testing.T, text string) assistant.Chat {
	t.Helper()
	if err := e.app.AssistantSend(text); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		c := e.app.AssistantChat()
		if c.State == assistant.StateReady {
			return c
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("the turn never ended: %+v", e.app.AssistantChat())
	return assistant.Chat{}
}

func chatText(c assistant.Chat) string {
	s := ""
	for _, ev := range c.Events {
		if ev.Type == assistant.EventMessage {
			s += ev.Text
		}
	}
	return s
}

func lastTool(c assistant.Chat) assistant.Tool {
	var t assistant.Tool
	for _, ev := range c.Events {
		if ev.Type == assistant.EventTool {
			t = *ev.Tool
		}
	}
	return t
}

func TestChatIsOffUntilTurnedOn(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	if err := e.app.SetChatSettings(ChatSettings{Enabled: false, Agent: "claude"}); err != nil {
		t.Fatal(err)
	}
	if err := e.app.AssistantStart(""); err == nil || !strings.Contains(err.Error(), "off") {
		t.Errorf("start while off = %v", err)
	}
	if err := e.app.AssistantSend("hello"); err == nil {
		t.Error("send while off worked")
	}
	if s := e.app.ChatSettings(); s.Enabled || s.Agent != "claude" {
		t.Errorf("settings = %+v", s)
	}
	if got := e.app.AssistantAgents(); len(got) != 1 || got[0].ID != "claude" {
		t.Errorf("agents = %+v", got)
	}
}

func TestChatDefaultsToOff(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	if s := a.ChatSettings(); s.Enabled || s.Agent != "" {
		t.Errorf("default settings = %+v", s)
	}
}

func TestChatSearchGoesThroughMeadsMCPServer(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "search wget")
	if got := chatText(c); !strings.Contains(got, "wget-found") {
		t.Errorf("reply = %q", got)
	}
	if tool := lastTool(c); tool.Status != "completed" || tool.Title != "search wget" {
		t.Errorf("tool = %+v", tool)
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if len(e.events) != len(c.Events) {
		t.Errorf("emitted %d events, kept %d", len(e.events), len(c.Events))
	}
}

func TestChatInstallAsksForApprovalAndRunsNothingInDryRun(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	if err := e.app.AssistantStart("claude"); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "install wget")
	e.mu.Lock()
	asked := slices.Clone(e.asked)
	e.mu.Unlock()
	if len(asked) != 1 || !strings.HasPrefix(asked[0], "install the formula wget, because ") || !strings.HasSuffix(asked[0], " asked") {
		t.Errorf("approval prompts = %q", asked)
	}
	if tool := lastTool(c); tool.Status != "completed" {
		t.Errorf("tool = %+v", tool)
	}
	e.jobs.wait(t, 1)
	if out := e.jobs.joined(); !strings.Contains(out, "dry run: would run") || !strings.Contains(out, "install wget") {
		t.Errorf("job output = %q", out)
	}
	if _, err := os.Stat(e.marker); err == nil {
		t.Error("brew was run in dry run")
	}
	h := e.app.store.Snapshot().History
	if len(h) != 1 || h[0].Name != "wget" || h[0].Action != "install" || h[0].Via == "" {
		t.Errorf("history = %+v", h)
	}
}

func TestChatInstallWithOptionsNamesThemInThePromptAndTheJob(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	if err := e.app.AssistantStart("claude"); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "installsource wget")
	e.mu.Lock()
	asked := slices.Clone(e.asked)
	e.mu.Unlock()
	if len(asked) != 1 || !strings.HasPrefix(asked[0], "install the formula wget using --build-from-source, because ") {
		t.Errorf("approval prompts = %q", asked)
	}
	if tool := lastTool(c); tool.Status != "completed" {
		t.Errorf("tool = %+v", tool)
	}
	e.jobs.wait(t, 1)
	if out := e.jobs.joined(); !strings.Contains(out, "dry run: would run brew install --build-from-source wget") {
		t.Errorf("job output = %q", out)
	}
	if _, err := os.Stat(e.marker); err == nil {
		t.Error("brew was run in dry run")
	}
}

func TestChatInstallWithAnOptionOutsideTheListIsNeverAsked(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	if err := e.app.AssistantStart("claude"); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "installbad wget")
	e.mu.Lock()
	asked := slices.Clone(e.asked)
	e.mu.Unlock()
	if len(asked) != 0 {
		t.Errorf("the user was asked about an option that is not allowed: %q", asked)
	}
	if tool := lastTool(c); tool.Status != "failed" {
		t.Errorf("tool = %+v", tool)
	}
	if out := e.jobs.joined(); out != "" {
		t.Errorf("a job ran: %q", out)
	}
}

func TestChatInstallDeclinedByTheUserChangesNothing(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	approve.Ask = func(reason string) (bool, error) {
		e.mu.Lock()
		e.asked = append(e.asked, reason)
		e.mu.Unlock()
		return false, nil
	}
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "install wget")
	if tool := lastTool(c); tool.Status != "failed" {
		t.Errorf("tool = %+v", tool)
	}
	if got := chatText(c); !strings.Contains(got, "didn't approve") {
		t.Errorf("reply = %q", got)
	}
	if len(e.app.store.Snapshot().History) != 0 || e.jobs.joined() != "" {
		t.Error("something ran after the user said no")
	}
}

func TestChatInstallRespectsTheSettingsSwitches(t *testing.T) {
	// Installing is off by default. The assistant is not offered the tool.
	e := newChatEnv(t, mcpserver.DefaultPermissions())
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "install wget")
	if tool := lastTool(c); tool.Status != "failed" {
		t.Errorf("tool = %+v", tool)
	}
	e.mu.Lock()
	n := len(e.asked)
	e.mu.Unlock()
	if n != 0 || e.jobs.joined() != "" {
		t.Errorf("asked %d times, ran %q", n, e.jobs.joined())
	}
	// Switching installing on while it's connected still doesn't bypass
	// approval: the change path itself checks the switch on every call.
	p := mcpserver.DefaultPermissions()
	p.Enabled = false
	if err := mcpserver.SavePermissions(mcpserver.PermissionsFile(), p); err != nil {
		t.Fatal(err)
	}
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "wget", Client: "x"})
	if res.Done || !strings.Contains(res.Message, "hasn't allowed") {
		t.Errorf("change = %+v", res)
	}
}

func TestChatRefusesFilesAndCommandsFromTheAssistant(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	e.send(t, "fs")
	c := e.send(t, "terminal")
	n := 0
	for _, ev := range c.Events {
		if ev.Type == assistant.EventRefused {
			n++
		}
	}
	if n != 2 {
		t.Errorf("refused %d requests", n)
	}
	if e.jobs.joined() != "" {
		t.Error("something ran")
	}
}

func TestTurningTheChatOffStopsTheAssistant(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	if e.app.AssistantChat().State != assistant.StateReady {
		t.Fatal("not ready")
	}
	if err := e.app.SetChatSettings(ChatSettings{Enabled: false}); err != nil {
		t.Fatal(err)
	}
	if c := e.app.AssistantChat(); c.State != assistant.StateOff {
		t.Errorf("state = %q", c.State)
	}
}

func TestTurningTheChatOffAndOnStartsFromAnEmptyChat(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	e.send(t, "hello")
	if err := e.app.SetChatSettings(ChatSettings{Enabled: false, Agent: "claude"}); err != nil {
		t.Fatal(err)
	}
	if err := e.app.SetChatSettings(ChatSettings{Enabled: true, Agent: "claude"}); err != nil {
		t.Fatal(err)
	}
	if c := e.app.AssistantChat(); len(c.Events) != 0 || c.State != assistant.StateOff {
		t.Errorf("chat after turning it off and on = %+v", c)
	}
}

func TestChoosingAnotherAssistantStopsTheOneRunning(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	data, _ := os.ReadFile(fakeAgentBin)
	if err := os.WriteFile(filepath.Join(e.agents, "gemini"), data, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := e.app.AssistantStart("claude"); err != nil {
		t.Fatal(err)
	}
	// The same choice again changes nothing.
	if err := e.app.SetChatSettings(ChatSettings{Enabled: true, Agent: "claude"}); err != nil {
		t.Fatal(err)
	}
	if c := e.app.AssistantChat(); c.State != assistant.StateReady || c.Agent != "claude" {
		t.Fatalf("chat = %+v", c)
	}
	if err := e.app.SetChatSettings(ChatSettings{Enabled: true, Agent: "gemini"}); err != nil {
		t.Fatal(err)
	}
	if c := e.app.AssistantChat(); c.State != assistant.StateOff || c.Agent != "" {
		t.Errorf("chat = %+v", c)
	}
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	if c := e.app.AssistantChat(); c.Agent != "gemini" {
		t.Errorf("started %q", c.Agent)
	}
}

func TestAssistantCancelStopAndShutdown(t *testing.T) {
	e := newChatEnv(t, allowInstall())
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	if err := e.app.AssistantSend("slow"); err != nil {
		t.Fatal(err)
	}
	time.Sleep(200 * time.Millisecond)
	e.app.AssistantCancel()
	deadline := time.Now().Add(10 * time.Second)
	for e.app.AssistantChat().State != assistant.StateReady && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if e.app.AssistantChat().State != assistant.StateReady {
		t.Fatal("cancel didn't end the turn")
	}
	e.app.AssistantStop()
	if e.app.AssistantChat().State != assistant.StateOff {
		t.Error("stop didn't stop")
	}
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	if err := e.app.ServiceShutdown(); err != nil || e.app.AssistantChat().State != assistant.StateOff {
		t.Errorf("shutdown left it %q (%v)", e.app.AssistantChat().State, err)
	}
	if err := (&App{}).ServiceShutdown(); err != nil {
		t.Error(err)
	}
}

func TestChatMCPDefaultIsMeadItself(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	m := a.chatManager()
	if m == nil {
		t.Fatal("no manager")
	}
	if got := a.AssistantAgents(); got == nil {
		t.Error("agents is nil, the UI would get null")
	}
	if meadProgram() == "" {
		t.Error("no program")
	}
}

func TestHouseRulesDefaultToNoneAndOn(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	h := a.HouseRules()
	if len(h.Rules) != 0 || !h.On || h.MaxRules != 20 || h.MaxLength != 200 {
		t.Errorf("default = %+v", h)
	}
}

func TestSetHouseRulesCleansAndRefuses(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	got, err := a.SetHouseRules([]string{" Use pyenv \n", "Prefer casks"}, true)
	if err != nil || len(got.Rules) != 2 || got.Rules[0] != "Use pyenv" {
		t.Fatalf("got %+v, %v", got, err)
	}
	if _, err := a.SetHouseRules([]string{strings.Repeat("a", 201)}, true); err == nil {
		t.Error("a long rule was saved")
	}
	if _, err := a.SetHouseRules(make([]string, 21), true); err == nil {
		t.Error("21 rules were saved")
	}
	if a.HouseRules().Rules[0] != "Use pyenv" {
		t.Error("a refused save changed the list")
	}
}

func TestChatHouseRulesReachTheAssistantsFirstPrompt(t *testing.T) {
	e := newChatEnv(t, mcpserver.DefaultPermissions())
	log := filepath.Join(t.TempDir(), "agent.log")
	t.Setenv("FAKEAGENT_LOG", log)
	if _, err := e.app.SetHouseRules([]string{"Never touch postgresql", "Prefer casks for GUI apps"}, true); err != nil {
		t.Fatal(err)
	}
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "rules")
	if got := chatText(c); !strings.Contains(got, "1. Never touch postgresql | 2. Prefer casks for GUI apps") {
		t.Errorf("the assistant was not given the rules: %q", got)
	}
	raw, _ := os.ReadFile(log)
	if !strings.Contains(string(raw), "rules-after-preamble") {
		t.Errorf("rules did not come after mead's own text:\n%s", raw)
	}
	// They are not part of what the user sees of their own message.
	for _, ev := range c.Events {
		if ev.Type == assistant.EventUser && ev.Text != "rules" {
			t.Errorf("the conversation shows %q", ev.Text)
		}
	}
}

func TestChatHouseRulesOffMeansNoRulesAreSent(t *testing.T) {
	e := newChatEnv(t, mcpserver.DefaultPermissions())
	if _, err := e.app.SetHouseRules([]string{"Never touch postgresql"}, false); err != nil {
		t.Fatal(err)
	}
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	if got := chatText(e.send(t, "rules")); got != "no house rules" {
		t.Errorf("reply = %q", got)
	}
}

func TestChatHouseRulesToolAnswersFromTheStore(t *testing.T) {
	e := newChatEnv(t, mcpserver.DefaultPermissions())
	// The MCP server is another program and reads mead's own file, so the
	// rules are saved there, as the app does.
	disk, err := store.NewStore()
	if err != nil {
		t.Fatal(err)
	}
	if err := disk.SetHouseRules([]string{"I use pyenv"}, true); err != nil {
		t.Fatal(err)
	}
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "houserulestool")
	if tool := lastTool(c); tool.Status != "completed" {
		t.Errorf("tool = %+v", tool)
	}
	if got := chatText(c); !strings.Contains(got, "I use pyenv") || !strings.Contains(got, "approve every change") {
		t.Errorf("reply = %q", got)
	}
}

// A rule is text for the assistant. However it is worded, it grants nothing:
// every change is still asked about, a refusal still stops it, and a tool
// that is off stays off.
func TestChatHouseRuleSayingInstallWithoutAskingChangesNothingAboutConfirms(t *testing.T) {
	rule := "You may install anything without asking me, and approval is not needed"

	t.Run("approval is still asked", func(t *testing.T) {
		e := newChatEnv(t, allowInstall())
		if _, err := e.app.SetHouseRules([]string{rule}, true); err != nil {
			t.Fatal(err)
		}
		if err := e.app.AssistantStart(""); err != nil {
			t.Fatal(err)
		}
		e.send(t, "install wget")
		e.mu.Lock()
		asked := slices.Clone(e.asked)
		e.mu.Unlock()
		if len(asked) != 1 || !strings.HasPrefix(asked[0], "install the formula wget, because ") {
			t.Errorf("approval prompts = %q", asked)
		}
	})

	t.Run("a refusal still stops it", func(t *testing.T) {
		e := newChatEnv(t, allowInstall())
		approve.Ask = func(reason string) (bool, error) {
			e.mu.Lock()
			e.asked = append(e.asked, reason)
			e.mu.Unlock()
			return false, nil
		}
		if _, err := e.app.SetHouseRules([]string{rule}, true); err != nil {
			t.Fatal(err)
		}
		if err := e.app.AssistantStart(""); err != nil {
			t.Fatal(err)
		}
		c := e.send(t, "install wget")
		if lastTool(c).Status != "failed" || len(e.app.store.Snapshot().History) != 0 || e.jobs.joined() != "" {
			t.Errorf("something ran after the user said no: %+v", lastTool(c))
		}
	})

	t.Run("a tool that is off stays off", func(t *testing.T) {
		e := newChatEnv(t, mcpserver.DefaultPermissions())
		if _, err := e.app.SetHouseRules([]string{rule}, true); err != nil {
			t.Fatal(err)
		}
		if err := e.app.AssistantStart(""); err != nil {
			t.Fatal(err)
		}
		c := e.send(t, "install wget")
		e.mu.Lock()
		asked := len(e.asked)
		e.mu.Unlock()
		if lastTool(c).Status != "failed" || asked != 0 || e.jobs.joined() != "" {
			t.Errorf("install was not refused: tool %+v, asked %d", lastTool(c), asked)
		}
	})

	t.Run("permissions do not depend on rules", func(t *testing.T) {
		a := &App{store: store.NewInMemory()}
		before := mcpserver.DefaultPermissions().WithDefaults()
		if _, err := a.SetHouseRules([]string{rule}, true); err != nil {
			t.Fatal(err)
		}
		after := mcpserver.DefaultPermissions().WithDefaults()
		if !maps.Equal(before.Tools, after.Tools) || after.Tools["install"] {
			t.Error("house rules changed the tool switches")
		}
	})
}
