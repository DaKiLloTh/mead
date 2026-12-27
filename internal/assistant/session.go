package assistant

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"
)

// ProtocolVersion is the ACP version mead speaks.
const ProtocolVersion = 1

// MCPServer is the one tool server the agent is given.
type MCPServer struct {
	Name    string
	Command string
	Args    []string
}

// Options is what a Manager needs from the app.
type Options struct {
	// Emit sends an event to the UI.
	Emit func(Event)
	// MCP is how the agent starts mead's MCP server.
	MCP func() MCPServer
	// Dir is the folder the agent works in. It should be empty and private.
	Dir func() string
	// Dirs is where agents are found and the PATH they get.
	Dirs func() []string
	// Home is the user's home folder, where other apps keep agents they
	// downloaded. Blank looks nowhere.
	Home func() string
	// Custom is the assistants the user added.
	Custom func() []Agent
	// Version is mead's version, for the agent to see.
	Version string
}

// maxEvents is how much of the conversation is kept for a panel opened later.
const maxEvents = 500

// Timeouts, variables for tests.
var (
	startTimeout = 60 * time.Second
	// cancelGrace is how long mead waits for an agent to end a cancelled turn
	// before it gives up on it.
	cancelGrace = 8 * time.Second
	stopGrace   = 2 * time.Second
)

// preamble starts the first message to the agent. The user doesn't see it.
const preamble = "You are the assistant inside mead, a Mac app for Homebrew. " +
	"Use only mead's tools (the mead MCP server) to look things up or change anything, and do not try to read files or run commands yourself. " +
	"Every change needs the user's approval, which mead asks for. Answer briefly.\n\nThe user says:\n"

// Manager runs at most one agent at a time.
type Manager struct {
	opts Options

	mu     sync.Mutex
	state  string
	agent  string
	name   string
	events []Event
	seq    int
	proc   *proc
	turn   int
}

// NewManager makes a Manager with no agent running.
func NewManager(o Options) *Manager {
	if o.Emit == nil {
		o.Emit = func(Event) {}
	}
	return &Manager{opts: o, state: StateOff}
}

// proc is one running agent.
type proc struct {
	cmd       *exec.Cmd
	rpc       *rpc
	sessionID string
	exited    chan struct{}
	stderr    *tail
	firstSent bool
	tools     map[string]Tool
	stopping  bool
	// grace is how long to wait after SIGTERM, read once when it started.
	grace time.Duration
}

// tail keeps the end of what a program wrote, for error messages.
type tail struct {
	mu  sync.Mutex
	buf []byte
}

func (t *tail) Write(p []byte) (int, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.buf = append(t.buf, p...)
	if len(t.buf) > 2000 {
		t.buf = t.buf[len(t.buf)-2000:]
	}
	return len(p), nil
}

func (t *tail) String() string {
	t.mu.Lock()
	defer t.mu.Unlock()
	return strings.TrimSpace(string(bytes.ToValidUTF8(t.buf, nil)))
}

// Agents lists the agents installed.
func (m *Manager) Agents() []Agent {
	dirs := m.opts.Dirs()
	agents := Detect(dirs)
	if m.opts.Home != nil {
		agents = append(agents, DetectZed(m.opts.Home())...)
	}
	if m.opts.Custom != nil {
		for _, c := range m.opts.Custom() {
			agents = append(agents, ResolveCustom(c, dirs))
		}
	}
	return agents
}

// Dirs is where agents are looked for, and the PATH they get.
func (m *Manager) Dirs() []string { return m.opts.Dirs() }

// Snapshot is the conversation so far.
func (m *Manager) Snapshot() Chat {
	m.mu.Lock()
	defer m.mu.Unlock()
	return Chat{State: m.state, Agent: m.agent, AgentName: m.name, Events: append([]Event{}, m.events...)}
}

// add records an event and sends it. The caller holds mu.
func (m *Manager) add(e Event) {
	m.seq++
	e.Seq = m.seq
	m.events = append(m.events, e)
	if len(m.events) > maxEvents {
		m.events = m.events[len(m.events)-maxEvents:]
	}
	m.opts.Emit(e)
}

func (m *Manager) emit(e Event) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.add(e)
}

// setState changes the state, telling the UI. The caller holds mu.
func (m *Manager) setState(s string) {
	if m.state == s {
		return
	}
	m.state = s
	m.add(Event{Type: EventState, State: s})
}

// Start starts the agent with this ID and opens a session with it. It replaces
// any agent already running, and clears the conversation.
func (m *Manager) Start(ctx context.Context, id string) error {
	var agent *Agent
	for _, a := range m.Agents() {
		if a.ID == id {
			agent = &a
			break
		}
	}
	if agent == nil {
		return fmt.Errorf("mead can't find an assistant called %q on this Mac", id)
	}
	m.Stop()
	m.mu.Lock()
	m.events, m.agent, m.name = nil, id, ""
	m.setState(StateStarting)
	m.mu.Unlock()

	p, err := m.launch(ctx, *agent)
	if err != nil {
		m.mu.Lock()
		m.agent = ""
		m.add(Event{Type: EventError, Text: err.Error()})
		m.setState(StateOff)
		m.mu.Unlock()
		return err
	}
	m.mu.Lock()
	m.proc = p
	m.setState(StateReady)
	m.mu.Unlock()
	go func() {
		<-p.exited
		m.mu.Lock()
		defer m.mu.Unlock()
		if m.proc != p {
			return
		}
		m.proc = nil
		m.agent = ""
		if !p.stopping {
			text := "The assistant stopped."
			if s := p.stderr.String(); s != "" {
				text += " " + lastLine(s)
			}
			m.add(Event{Type: EventError, Text: text})
		}
		m.setState(StateOff)
	}()
	return nil
}

func lastLine(s string) string {
	lines := strings.Split(strings.TrimSpace(s), "\n")
	return strings.TrimSpace(lines[len(lines)-1])
}

// startProc starts the program in its own process group and begins reading
// what it says. The handlers are set before the first line is read.
func startProc(a Agent, dirs []string, cwd string, onRequest func(*proc, string, json.RawMessage) (any, *rpcError), onNotify func(*proc, string, json.RawMessage)) (*proc, error) {
	// The agent outlives the request that started it, so it isn't tied to a context.
	cmd := exec.Command(a.Path, a.Args...)
	cmd.Dir = cwd
	cmd.Env = agentEnv(a, dirs)
	ownGroup(cmd)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	p := &proc{cmd: cmd, exited: make(chan struct{}), stderr: &tail{}, tools: map[string]Tool{}, grace: stopGrace}
	cmd.Stderr = p.stderr
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("couldn't start %s: %v", a.Name, err)
	}
	p.rpc = newRPC(stdin)
	p.rpc.onRequest = func(method string, params json.RawMessage) (any, *rpcError) { return onRequest(p, method, params) }
	if onNotify != nil {
		p.rpc.onNotify = func(method string, params json.RawMessage) { onNotify(p, method, params) }
	}
	go p.rpc.serve(stdout)
	go func() {
		<-p.rpc.done
		// The agent closed its output. Make sure it's gone.
		killProc(p)
	}()
	go func() {
		_ = cmd.Wait()
		close(p.exited)
	}()
	return p, nil
}

// agentEnv is the environment an agent starts with: mead's own, so HOME and
// the user's other variables are kept, then the agent's own settings, and a
// PATH with the folders adapters need first.
func agentEnv(a Agent, dirs []string) []string {
	env := os.Environ()
	current := os.Getenv("PATH")
	for k, v := range a.Env {
		if k == "PATH" {
			current = v
			continue
		}
		env = append(env, k+"="+v)
	}
	return append(env, "PATH="+childPath(dirs, current))
}

// launch starts the program and does the ACP handshake.
func (m *Manager) launch(ctx context.Context, a Agent) (*proc, error) {
	dirs := m.opts.Dirs()
	cwd := m.opts.Dir()
	if err := os.MkdirAll(cwd, 0o700); err != nil {
		return nil, err
	}
	p, err := startProc(a, dirs, cwd, m.handleRequest, m.handleNotify)
	if err != nil {
		return nil, err
	}
	fail := func(err error) (*proc, error) {
		killProc(p)
		if s := p.stderr.String(); s != "" {
			err = fmt.Errorf("%v (%s)", err, lastLine(s))
		}
		return nil, err
	}
	hctx, cancel := context.WithTimeout(ctx, startTimeout)
	defer cancel()
	var init struct {
		AgentInfo struct {
			Name  string `json:"name"`
			Title string `json:"title"`
		} `json:"agentInfo"`
	}
	err = p.rpc.call(hctx, "initialize", initializeParams(m.opts.Version), &init)
	if err != nil {
		return fail(fmt.Errorf("%s didn't start a chat: %v", a.Name, err))
	}
	srv := m.opts.MCP()
	var sess struct {
		SessionID string `json:"sessionId"`
	}
	err = p.rpc.call(hctx, "session/new", map[string]any{
		"cwd": cwd,
		"mcpServers": []map[string]any{{
			"name": srv.Name, "command": srv.Command, "args": nonNil(srv.Args), "env": []any{},
		}},
	}, &sess)
	if err != nil {
		var re *rpcError
		if errors.As(err, &re) && re.Code == codeRefused {
			return fail(fmt.Errorf("%s needs you to sign in first. Run it once in a terminal, then try again", a.Name))
		}
		return fail(fmt.Errorf("%s couldn't open a chat: %v", a.Name, err))
	}
	if sess.SessionID == "" {
		return fail(fmt.Errorf("%s didn't open a chat", a.Name))
	}
	p.sessionID = sess.SessionID
	name := init.AgentInfo.Title
	if name == "" {
		name = init.AgentInfo.Name
	}
	m.mu.Lock()
	m.name = name
	m.mu.Unlock()
	return p, nil
}

// initializeParams is mead's side of the handshake. mead advertises nothing:
// the agent can't read or write files or run commands through mead.
func initializeParams(version string) map[string]any {
	return map[string]any{
		"protocolVersion": ProtocolVersion,
		"clientCapabilities": map[string]any{
			"fs":       map[string]bool{"readTextFile": false, "writeTextFile": false},
			"terminal": false,
		},
		"clientInfo": map[string]string{"name": "mead", "title": "mead", "version": version},
	}
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

// kill stops the agent's whole process group, politely and then for good.
func killProc(p *proc) {
	select {
	case <-p.exited:
		// The leader is gone. Helpers it started may not be.
		signalGroup(p.cmd, true)
		return
	default:
	}
	_ = p.cmd.Process.Signal(os.Interrupt)
	signalGroup(p.cmd, false)
	select {
	case <-p.exited:
	case <-time.After(p.grace):
		signalGroup(p.cmd, true)
		<-p.exited
	}
	signalGroup(p.cmd, true)
}

// Stop ends the agent, if one is running, and everything it started.
func (m *Manager) Stop() {
	m.mu.Lock()
	p := m.proc
	if p != nil {
		p.stopping = true
	}
	m.mu.Unlock()
	if p != nil {
		killProc(p)
		<-p.exited
		// The watcher clears the state; wait for it so Stop is complete.
		for i := 0; i < 200; i++ {
			m.mu.Lock()
			gone := m.proc != p
			m.mu.Unlock()
			if gone {
				break
			}
			time.Sleep(5 * time.Millisecond)
		}
	}
}

// Send gives the agent the user's message. The reply comes as events.
func (m *Manager) Send(text string) error {
	text = strings.TrimSpace(text)
	if text == "" {
		return errors.New("write a message first")
	}
	m.mu.Lock()
	p := m.proc
	switch {
	case p == nil:
		m.mu.Unlock()
		return errors.New("the assistant isn't running")
	case m.state != StateReady:
		m.mu.Unlock()
		return errors.New("the assistant is still answering")
	}
	m.turn++
	turn := m.turn
	m.add(Event{Type: EventUser, Text: text})
	m.setState(StateBusy)
	prompt := text
	if !p.firstSent {
		p.firstSent = true
		prompt = preamble + text
	}
	m.mu.Unlock()

	go func() {
		var res struct {
			StopReason string `json:"stopReason"`
		}
		err := p.rpc.call(context.Background(), "session/prompt", map[string]any{
			"sessionId": p.sessionID,
			"prompt":    []map[string]string{{"type": "text", "text": prompt}},
		}, &res)
		m.mu.Lock()
		defer m.mu.Unlock()
		if m.turn != turn || m.proc != p {
			return // abandoned after a cancel, or the agent is gone
		}
		if err != nil {
			if !errors.Is(err, errClosed) {
				m.add(Event{Type: EventError, Text: fmt.Sprintf("The assistant failed: %v", err)})
			}
		} else {
			m.add(Event{Type: EventDone, StopReason: res.StopReason})
		}
		if m.proc == p {
			m.setState(StateReady)
		}
	}()
	return nil
}

// Cancel asks the agent to stop what it's doing. If it doesn't end the turn
// soon, mead ends it for the user.
func (m *Manager) Cancel() {
	m.mu.Lock()
	p, turn := m.proc, m.turn
	busy := p != nil && m.state == StateBusy
	m.mu.Unlock()
	if !busy {
		return
	}
	_ = p.rpc.notify("session/cancel", map[string]string{"sessionId": p.sessionID})
	time.AfterFunc(cancelGrace, func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		if m.turn != turn || m.proc != p || m.state != StateBusy {
			return
		}
		m.turn++ // the late answer, if any, is ignored
		m.add(Event{Type: EventDone, StopReason: "cancelled"})
		m.setState(StateReady)
	})
}
