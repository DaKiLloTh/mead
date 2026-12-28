package app

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/assistant"
	"mead/internal/brew"
	"mead/internal/houserules"
	"mead/internal/jobs"
	"mead/internal/mcpserver"
	"mead/internal/store"
)

// The chat with an AI assistant. mead is an Agent Client Protocol client (see
// internal/assistant and docs/assistant.md). It is off until the user turns it
// on in Settings.

// ChatSettings is what Settings keeps about the chat.
type ChatSettings struct {
	// Enabled is false until the user turns the chat on.
	Enabled bool `json:"enabled"`
	// Agent is the ID of the assistant they chose, or blank.
	Agent string `json:"agent"`
}

// chatState is the chat's manager, made when first needed, and the places
// tests replace.
type chatState struct {
	once sync.Once
	m    *assistant.Manager
	// Replaced in tests.
	dirs func() []string
	home func() string
	mcp  func() assistant.MCPServer
	dir  func() string
	emit func(assistant.Event)
}

// meadProgram is this copy of mead, with symlinks resolved.
func meadProgram() string {
	exe, err := os.Executable()
	if err != nil {
		return "/Applications/mead.app/Contents/MacOS/mead"
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	return exe
}

func (a *App) chatManager() *assistant.Manager {
	c := &a.chat
	c.once.Do(func() {
		o := assistant.Options{Version: mcpserver.AppVersion(), Emit: c.emit, Dirs: c.dirs, MCP: c.mcp, Dir: c.dir, Home: c.home}
		o.Rules = func() []string {
			rules, on := a.store.HouseRules()
			if !on {
				return nil
			}
			return rules
		}
		o.Custom = func() []assistant.Agent {
			var list []assistant.Agent
			for _, c := range a.store.CustomAgents() {
				list = append(list, customToAgent(c))
			}
			return list
		}
		if o.Home == nil {
			o.Home = func() string {
				if _, isolated := assistant.IsolatedDirs(); isolated {
					return "" // nothing outside MEAD_ASSISTANT_DIRS, Zed's folder included
				}
				home, _ := os.UserHomeDir()
				return home
			}
		}
		if o.Emit == nil {
			o.Emit = func(e assistant.Event) {
				if app := application.Get(); app != nil {
					app.Event.Emit(assistant.EventName, e)
				}
			}
		}
		if o.Dirs == nil {
			o.Dirs = func() []string {
				if dirs, isolated := assistant.IsolatedDirs(); isolated {
					return dirs
				}
				brewBin := ""
				if p, err := brew.ResolveBrewPath(); err == nil {
					brewBin = filepath.Dir(p)
				}
				home, _ := os.UserHomeDir()
				return assistant.SearchDirs(os.Getenv("PATH"), home, brewBin)
			}
		}
		if o.MCP == nil {
			// The only tools the assistant gets are mead's own, which ask the
			// user to approve every change and follow the Settings switches.
			o.MCP = func() assistant.MCPServer {
				return assistant.MCPServer{Name: "mead", Command: meadProgram(), Args: []string{mcpserver.Flag}}
			}
		}
		if o.Dir == nil {
			o.Dir = func() string {
				dir, err := os.UserConfigDir()
				if err != nil {
					dir = os.TempDir()
				}
				return filepath.Join(dir, "mead", "assistant")
			}
		}
		c.m = assistant.NewManager(o)
	})
	return c.m
}

// ServiceShutdown stops the assistant, and everything it started, when mead
// quits.
func (a *App) ServiceShutdown() error {
	if a.jobs != nil {
		a.jobs.DropQueued(jobs.DropQuit)
	}
	if a.try != nil {
		a.try.Shutdown()
	}
	if a.chat.m != nil {
		a.chat.m.Stop()
	}
	return nil
}

// ChatSettings says whether the chat is on and which assistant it uses.
func (a *App) ChatSettings() ChatSettings {
	on, agent := a.store.Assistant()
	return ChatSettings{Enabled: on, Agent: agent}
}

// SetChatSettings turns the chat on or off and chooses the assistant. Turning
// it off stops the assistant and forgets the conversation. Choosing a
// different assistant stops the one running, and the chat starts the new one
// the next time it is used.
func (a *App) SetChatSettings(s ChatSettings) error {
	m := a.chatManager()
	if !s.Enabled {
		m.Reset()
	} else if running := m.Snapshot().Agent; running != "" && s.Agent != "" && running != s.Agent {
		m.Stop()
	}
	return a.store.SetAssistant(s.Enabled, s.Agent)
}

// HouseRules is the user's list of preferences for Meadow (docs/assistant.md,
// "House rules").
type HouseRules struct {
	Rules []string `json:"rules"`
	// On is false when the user turned the rules off without deleting them.
	On bool `json:"on"`
	// MaxRules and MaxLength are the limits, so Settings shows the same ones.
	MaxRules  int `json:"maxRules"`
	MaxLength int `json:"maxLength"`
}

// HouseRules is the list and whether it is in use.
func (a *App) HouseRules() HouseRules {
	rules, on := a.store.HouseRules()
	return HouseRules{Rules: rules, On: on, MaxRules: houserules.MaxRules, MaxLength: houserules.MaxLength}
}

// SetHouseRules saves the list and the switch. The rules go to an assistant as
// text at the start of each new conversation. They never approve anything,
// widen what an assistant may use or skip a confirm: nothing here is read by
// the code that approves changes.
func (a *App) SetHouseRules(rules []string, on bool) (HouseRules, error) {
	if err := a.store.SetHouseRules(rules, on); err != nil {
		return HouseRules{}, err
	}
	return a.HouseRules(), nil
}

// AssistantAgents lists the assistants installed on this Mac that mead can chat with.
func (a *App) AssistantAgents() []assistant.Agent {
	return a.chatManager().Agents()
}

// AssistantStart starts the assistant with this ID (blank for the one chosen in
// Settings). It returns when the assistant is ready, or says why it isn't.
// Changes to Updates, Taps and the like only ever go through mead's own tools.
func (a *App) AssistantStart(agent string) error {
	on, saved := a.store.Assistant()
	if !on {
		return errors.New("the assistant is off. Turn it on in Settings first")
	}
	if agent == "" {
		agent = saved
	}
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.chatManager().Start(ctx, agent)
}

// AssistantSend sends the user's message. The reply arrives as assistant:event events.
func (a *App) AssistantSend(text string) error { return a.AssistantAsk(text, "") }

// AssistantAsk is AssistantSend with a short description of what is on the
// user's screen (see docs/assistant.md, "What Meadow sees"). The agent gets
// it in front of the message. The conversation shows only the message.
func (a *App) AssistantAsk(text, screen string) error {
	if on, _ := a.store.Assistant(); !on {
		return errors.New("the assistant is off. Turn it on in Settings first")
	}
	return a.chatManager().SendWithScreen(text, cleanScreenLines(screen))
}

// cleanScreenLines hides credentials and control characters in the screen
// description, the way job output is cleaned before an assistant reads it: it
// can include a failed job's log or an error message.
func cleanScreenLines(screen string) string {
	lines := strings.Split(screen, "\n")
	for i, l := range lines {
		lines[i] = mcpserver.CleanJobText(l)
	}
	return strings.Join(lines, "\n")
}

// AssistantCancel stops the assistant's current answer.
func (a *App) AssistantCancel() { a.chatManager().Cancel() }

// AssistantStop ends the assistant and everything it started.
func (a *App) AssistantStop() { a.chatManager().Stop() }

// AssistantChat is the conversation so far, for a panel opened later.
func (a *App) AssistantChat() assistant.Chat { return a.chatManager().Snapshot() }

// customToAgent is an assistant the user added, as the manager runs it.
func customToAgent(c store.CustomAgent) assistant.Agent {
	return assistant.Agent{ID: c.ID, Name: c.Name, Path: c.Command, Args: c.Args, Env: c.Env, Source: assistant.SourceCustom}
}

// CustomAssistants are the assistants the user added in Settings, with what
// is needed to edit them.
func (a *App) CustomAssistants() []store.CustomAgent { return a.store.CustomAgents() }

// PickAssistantProgram shows the file chooser for an assistant's program and
// returns the path, or "" if the user cancelled.
func (a *App) PickAssistantProgram() (string, error) {
	return askOpenPath("Select an assistant program")
}

var envName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

// cleanCustom trims what the user typed and says what is wrong with it.
func cleanCustom(c store.CustomAgent) (store.CustomAgent, error) {
	c.Name = strings.TrimSpace(c.Name)
	c.Command = strings.TrimSpace(c.Command)
	switch {
	case c.Name == "":
		return c, errors.New("give the assistant a name")
	case len([]rune(c.Name)) > 60:
		return c, errors.New("the name is too long (60 letters at most)")
	case c.Command == "":
		return c, errors.New("choose the program to run, or type its name")
	}
	args := []string{}
	for _, arg := range c.Args {
		if arg = strings.TrimSpace(arg); arg != "" {
			args = append(args, arg)
		}
	}
	c.Args = args
	env := map[string]string{}
	for k, v := range c.Env {
		k = strings.TrimSpace(k)
		if k == "" && v == "" {
			continue
		}
		if !envName.MatchString(k) {
			return c, fmt.Errorf("%q isn't a valid environment variable name", k)
		}
		env[k] = v
	}
	c.Env = env
	return c, nil
}

func (a *App) searchDirs() []string { return a.chatManager().Dirs() }

// CheckAssistant starts the program the way a chat would, does the Agent
// Client Protocol handshake and stops it again, then says whether it works.
// It saves nothing and sends the program nothing but the handshake.
func (a *App) CheckAssistant(c store.CustomAgent) (assistant.CheckResult, error) {
	c, err := cleanCustom(c)
	if err != nil {
		return assistant.CheckResult{}, err
	}
	return assistant.Check(a.chatContext(), customToAgent(c), a.searchDirs(), mcpserver.AppVersion()), nil
}

func (a *App) chatContext() context.Context {
	if a.ctx != nil {
		return a.ctx
	}
	return context.Background()
}

// AssistantSaveResult is what SaveAssistant did.
type AssistantSaveResult struct {
	// Saved is false when the check failed and force was not set.
	Saved bool `json:"saved"`
	// ID is the saved assistant's ID.
	ID    string                `json:"id"`
	Check assistant.CheckResult `json:"check"`
}

// SaveAssistant adds an assistant, or changes the one with this ID, after
// checking that it starts and speaks the protocol. A program that only needs
// signing in to is saved. If the check fails nothing is saved, unless force
// is set (to keep one that isn't installed yet).
func (a *App) SaveAssistant(c store.CustomAgent, force bool) (AssistantSaveResult, error) {
	c, err := cleanCustom(c)
	if err != nil {
		return AssistantSaveResult{}, err
	}
	check := assistant.Check(a.chatContext(), customToAgent(c), a.searchDirs(), mcpserver.AppVersion())
	if !check.OK && !force {
		return AssistantSaveResult{Check: check}, nil
	}
	existing := a.store.CustomAgents()
	if c.ID == "" || !strings.HasPrefix(c.ID, "custom-") {
		c.ID = newCustomID(c.Name, existing)
	}
	if err := a.store.SaveCustomAgent(c); err != nil {
		return AssistantSaveResult{}, err
	}
	return AssistantSaveResult{Saved: true, ID: c.ID, Check: check}, nil
}

// newCustomID makes "custom-" and the name in lower case letters, with a
// number if that is taken.
func newCustomID(name string, existing []store.CustomAgent) string {
	var b strings.Builder
	for _, r := range strings.ToLower(name) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
		case b.Len() > 0 && !strings.HasSuffix(b.String(), "-"):
			b.WriteByte('-')
		}
	}
	slug := strings.Trim(b.String(), "-")
	if slug == "" {
		slug = "assistant"
	}
	taken := func(id string) bool {
		for _, e := range existing {
			if e.ID == id {
				return true
			}
		}
		return false
	}
	id := "custom-" + slug
	for n := 2; taken(id); n++ {
		id = fmt.Sprintf("custom-%s-%d", slug, n)
	}
	return id
}

// RemoveAssistant forgets an assistant the user added. If the chat was using
// it, the chat stops and falls back to the first assistant found.
func (a *App) RemoveAssistant(id string) error {
	if !strings.HasPrefix(id, "custom-") {
		return errors.New("only assistants you added can be removed")
	}
	if a.chat.m != nil && a.chat.m.Snapshot().Agent == id {
		a.chat.m.Stop()
	}
	if _, err := a.store.RemoveCustomAgent(id); err != nil {
		return err
	}
	if on, agent := a.store.Assistant(); agent == id {
		return a.store.SetAssistant(on, "")
	}
	return nil
}

// AssistantInstall is an assistant mead can install with Homebrew.
type AssistantInstall struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Formula string `json:"formula"`
}

// assistantInstalls are the assistants Homebrew has a formula for that speak
// the protocol with nothing more to install. Claude Code's adapter is an npm
// package and needs Node, so it isn't one click (docs/assistant.md).
var assistantInstalls = []AssistantInstall{
	{ID: "gemini", Name: "Gemini CLI", Formula: "gemini-cli"},
	{ID: "opencode", Name: "OpenCode", Formula: "opencode"},
}

// AssistantInstallOptions lists the assistants mead can install for the user.
func (a *App) AssistantInstallOptions() []AssistantInstall {
	return append([]AssistantInstall{}, assistantInstalls...)
}

// InstallAssistant installs one of the AssistantInstallOptions with Homebrew,
// as a normal install job.
func (a *App) InstallAssistant(id string) string {
	for _, o := range assistantInstalls {
		if o.ID == id {
			return a.Install(o.Formula, false)
		}
	}
	return a.jobs.Fail("Install assistant", fmt.Sprintf("mead doesn't know an assistant called %q", id))
}
