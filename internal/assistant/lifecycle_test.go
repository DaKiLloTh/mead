package assistant

import (
	"context"
	"encoding/json"
	"io"
	"os/exec"
	"strings"
	"sync"
	"testing"
	"time"
)

// agentsRunning counts the fake agents of this rig still alive.
func agentsRunning(r *rig) int {
	out, _ := exec.Command("pgrep", "-f", r.dir+"/claude-agent-acp").Output()
	return len(strings.Fields(string(out)))
}

func waitNoAgents(t *testing.T, r *rig) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if agentsRunning(r) == 0 {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("%d agent process(es) still running", agentsRunning(r))
}

func TestConcurrentStartsLeaveOneAgent(t *testing.T) {
	t.Setenv("FAKEAGENT_INIT_DELAY", "150ms")
	r := newRig(t)
	var wg sync.WaitGroup
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); _ = r.m.Start(context.Background(), "claude") }()
	}
	wg.Wait()
	if c := r.m.Snapshot(); c.State != StateReady {
		t.Fatalf("state = %s", c.State)
	}
	if n := agentsRunning(r); n != 1 {
		t.Errorf("%d agents running, want 1", n)
	}
	r.m.Stop()
	waitNoAgents(t, r)
}

func TestStopDuringStartCancelsIt(t *testing.T) {
	t.Setenv("FAKEAGENT_INIT_DELAY", "2s")
	r := newRig(t)
	done := make(chan error, 1)
	go func() { done <- r.m.Start(context.Background(), "claude") }()
	r.waitFor(t, "starting", func(c Chat) bool { return c.State == StateStarting })
	time.Sleep(100 * time.Millisecond) // the agent is running, mid-handshake
	began := time.Now()
	r.m.Stop()
	if time.Since(began) > 3*time.Second {
		t.Errorf("Stop waited %v for the handshake", time.Since(began))
	}
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("Start never returned after Stop")
	}
	if c := r.m.Snapshot(); c.State != StateOff || c.Agent != "" {
		t.Errorf("after Stop: %+v", c)
	}
	waitNoAgents(t, r)
	if err := r.m.Send("hello"); err == nil {
		t.Error("Send worked on a stopped assistant")
	}
}

func TestStopWhileAHandshakeFinishesLateStillWins(t *testing.T) {
	// Stop lands after the agent answered but before Start records it.
	t.Setenv("FAKEAGENT_INIT_DELAY", "50ms")
	r := newRig(t)
	for i := 0; i < 5; i++ {
		done := make(chan struct{})
		go func() { _ = r.m.Start(context.Background(), "claude"); close(done) }()
		time.Sleep(time.Duration(40+i*10) * time.Millisecond)
		r.m.Stop()
		<-done
		if c := r.m.Snapshot(); c.State != StateOff {
			t.Fatalf("round %d: state = %s", i, c.State)
		}
		waitNoAgents(t, r)
	}
}

func TestLongReplyKeepsTheQuestion(t *testing.T) {
	r := newRig(t)
	r.start(t)
	c := r.say(t, "long 3000")
	if len(find(c, EventUser)) != 1 {
		t.Fatalf("the question was lost: %v", types(c))
	}
	if got := joinText(c, EventMessage); got != strings.Repeat("tok ", 3000) {
		t.Errorf("reply is %d bytes", len(got))
	}
	if len(c.Events) > 20 {
		t.Errorf("%d events for one reply: chunks were not joined", len(c.Events))
	}
}

func TestChunksJoinOnlyWhenConsecutiveAndOfOneKind(t *testing.T) {
	m := NewManager(Options{})
	var sent []Event
	m.opts.Emit = func(e Event) { sent = append(sent, e) }
	for _, e := range []Event{
		{Type: EventMessage, Text: "a"}, {Type: EventMessage, Text: "b"},
		{Type: EventThought, Text: "c"}, {Type: EventThought, Text: "d"},
		{Type: EventMessage, Text: "e"},
		{Type: EventTool, Tool: &Tool{ID: "1"}},
		{Type: EventMessage, Text: "f"},
	} {
		m.emit(e)
	}
	c := m.Snapshot()
	var got []string
	for _, e := range c.Events {
		got = append(got, e.Type+":"+e.Text)
	}
	want := "message:ab thought:cd message:e tool: message:f"
	if strings.Join(got, " ") != want {
		t.Errorf("events = %v", got)
	}
	// The UI still hears every chunk, numbered the same as the stored events.
	if len(sent) != 7 || sent[1].Text != "b" || sent[1].Seq != 2 {
		t.Errorf("sent = %+v", sent)
	}
	if c.Events[0].Seq != 2 || c.Events[len(c.Events)-1].Seq != 7 {
		t.Errorf("seqs = %+v", c.Events)
	}
}

func TestHugeConversationIsCappedByBytesAndKeepsUserMessages(t *testing.T) {
	m := NewManager(Options{})
	big := strings.Repeat("x", maxEventText)
	for turn := 0; turn < 40; turn++ {
		m.emit(Event{Type: EventUser, Text: "q"})
		for i := 0; i < 8; i++ {
			m.emit(Event{Type: EventMessage, Text: big})
			m.emit(Event{Type: EventTool, Tool: &Tool{ID: "t"}})
		}
	}
	c := m.Snapshot()
	size := 0
	users := 0
	for _, e := range c.Events {
		size += len(e.Text)
		if e.Type == EventUser {
			users++
		}
	}
	if size > maxChatBytes+maxEventText {
		t.Errorf("kept %d bytes", size)
	}
	if users < 10 {
		t.Errorf("only %d user messages kept", users)
	}
	if len(c.Events) > maxEvents {
		t.Errorf("%d events", len(c.Events))
	}
	if last := c.Events[len(c.Events)-1]; last.Seq != m.seq {
		t.Errorf("newest event was dropped")
	}
}

func TestEventsCapKeepsUserMessagesOverOlderAnswers(t *testing.T) {
	m := NewManager(Options{})
	m.emit(Event{Type: EventUser, Text: "first question"})
	for i := 0; i < maxEvents+10; i++ {
		m.emit(Event{Type: EventTool, Tool: &Tool{ID: "t"}})
	}
	c := m.Snapshot()
	if len(c.Events) != maxEvents || len(find(c, EventUser)) != 1 {
		t.Errorf("kept %d events, %d user", len(c.Events), len(find(c, EventUser)))
	}
}

func TestDuplicateResponseIDDoesNotWedgeTheReader(t *testing.T) {
	pr, pw := io.Pipe()
	c := newRPC(io.Discard)
	done := make(chan struct{})
	c.onNotify = func(string, json.RawMessage) { close(done) }
	go c.serve(pr)
	c.mu.Lock()
	c.pending["7"] = make(chan message, 1)
	c.mu.Unlock()
	go func() {
		pw.Write([]byte(`{"jsonrpc":"2.0","id":7,"result":{}}` + "\n"))
		pw.Write([]byte(`{"jsonrpc":"2.0","id":7,"result":{}}` + "\n"))
		pw.Write([]byte(`{"jsonrpc":"2.0","method":"x"}` + "\n"))
	}()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("the reader is stuck after a duplicate response id")
	}
}

func TestIsMeadToolNamesExactly(t *testing.T) {
	for title, want := range map[string]bool{
		"mcp__mead__search": true, "mead: search": true, "mead__install": true, "MCP__mead__list_updates": true,
		"mcp__mead__not_a_tool": false, "mead: not_a_tool": false, "mead.search": false, "mead:search": false,
		"mead: search; rm -rf /": false, "mcp__mead__": false, "mcp__meadow__search": false, "Run mcp__mead__search": false,
	} {
		if got := isMeadTool(title, "other"); got != want {
			t.Errorf("isMeadTool(%q) = %v, want %v", title, got, want)
		}
	}
	for _, kind := range []string{"fetch", "search", "think", "read", "edit", "execute", "delete", "move"} {
		if isMeadTool("mcp__mead__search", kind) {
			t.Errorf("kind %q counted as a mead tool", kind)
		}
	}
}

func TestEveryMeadToolIsRecognised(t *testing.T) {
	for _, name := range meadToolNames() {
		if !isMeadTool("mcp__mead__"+name, "other") || !isMeadTool("mead: "+name, "other") {
			t.Errorf("%s not recognised", name)
		}
	}
}

func TestDescribeRefusedCutsOnACharacter(t *testing.T) {
	params, _ := json.Marshal(map[string]string{"path": strings.Repeat("é", 250)})
	got := describeRefused("fs/read_text_file", params)
	if !strings.HasSuffix(got, "…") || strings.ContainsRune(got, '\uFFFD') {
		t.Errorf("got %q", got)
	}
	if n := len([]rune(strings.TrimSuffix(strings.TrimPrefix(got, "Asked to read "), "…"))); n != 200 {
		t.Errorf("kept %d characters", n)
	}
}

func TestResetStopsTheAgentAndForgetsTheConversation(t *testing.T) {
	r := newRig(t)
	r.start(t)
	r.say(t, "hello")
	r.m.Reset()
	c := r.m.Snapshot()
	if c.State != StateOff || len(c.Events) != 0 || c.AgentName != "" {
		t.Errorf("chat after Reset = %+v", c)
	}
	waitNoAgents(t, r)
}
