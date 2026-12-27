package app

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/assistant"
	"mead/internal/brew"
	"mead/internal/mcpserver"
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
		o := assistant.Options{Version: mcpserver.AppVersion(), Emit: c.emit, Dirs: c.dirs, MCP: c.mcp, Dir: c.dir}
		if o.Emit == nil {
			o.Emit = func(e assistant.Event) {
				if app := application.Get(); app != nil {
					app.Event.Emit(assistant.EventName, e)
				}
			}
		}
		if o.Dirs == nil {
			o.Dirs = func() []string {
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
// it off stops the assistant.
func (a *App) SetChatSettings(s ChatSettings) error {
	if !s.Enabled {
		a.chatManager().Stop()
	}
	return a.store.SetAssistant(s.Enabled, s.Agent)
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
func (a *App) AssistantSend(text string) error {
	if on, _ := a.store.Assistant(); !on {
		return errors.New("the assistant is off. Turn it on in Settings first")
	}
	return a.chatManager().Send(text)
}

// AssistantCancel stops the assistant's current answer.
func (a *App) AssistantCancel() { a.chatManager().Cancel() }

// AssistantStop ends the assistant and everything it started.
func (a *App) AssistantStop() { a.chatManager().Stop() }

// AssistantChat is the conversation so far, for a panel opened later.
func (a *App) AssistantChat() assistant.Chat { return a.chatManager().Snapshot() }
