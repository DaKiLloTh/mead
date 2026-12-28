package assistant

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
)

// stubMCP is an MCP server in a shell script: it answers initialize, then the one tool call it gets.
const stubMCP = `read l; echo '{"jsonrpc":"2.0","id":1,"result":{}}'; read l; read l; ` +
	`echo '{"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"RAWTOOLJSON {\"formulae\":[]}"}]}}'`

// screenshotRig is a rig whose fake agent is in screenshot mode and whose MCP server is the stub.
func screenshotRig(t *testing.T) *rig {
	t.Helper()
	t.Setenv("FAKEAGENT_SCREENSHOT", "1")
	r := newRig(t)
	r.m = NewManager(Options{
		Emit: func(e Event) { r.mu.Lock(); r.events = append(r.events, e); r.mu.Unlock() },
		MCP:  func() MCPServer { return MCPServer{Name: "mead", Command: "/bin/sh", Args: []string{"-c", stubMCP}} },
		Dir:  func() string { return filepath.Join(r.dir, "work") },
		Dirs: func() []string { return []string{r.dir} },
	})
	t.Cleanup(r.m.Stop)
	if err := r.m.Start(context.Background(), "claude"); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestScreenshotModeNamesItselfClaude(t *testing.T) {
	r := screenshotRig(t)
	if got := r.m.Snapshot().AgentName; got != "Claude" {
		t.Errorf("name = %q", got)
	}
}

func TestScreenshotModePDFAnswer(t *testing.T) {
	r := screenshotRig(t)
	c := r.say(t, "What do I need to work with PDFs?")
	tools := find(c, "tool")
	if len(tools) == 0 {
		t.Fatalf("no tool row; events = %v", types(c))
	}
	last := tools[len(tools)-1].Tool
	if last.Title != "Searching Homebrew for PDF tools" || last.Status != "completed" {
		t.Errorf("tool = %+v", last)
	}
	reply := joinText(c, "message")
	for _, want := range []string{"Homebrew has a few good options", "- **poppler**", "- **qpdf**"} {
		if !strings.Contains(reply, want) {
			t.Errorf("reply lacks %q: %q", want, reply)
		}
	}
	// The tool's output was sent with the tool update, and must not reach the chat in any form.
	for _, e := range c.Events {
		b, _ := json.Marshal(e)
		if strings.Contains(string(b), "RAWTOOLJSON") || strings.Contains(string(b), "mcp result") {
			t.Errorf("raw tool output in the chat: %s", b)
		}
	}
}

func TestScreenshotModePointing(t *testing.T) {
	r := screenshotRig(t)
	c := r.say(t, "How do I clean up old versions?")
	tools := find(c, "tool")
	if len(tools) == 0 || tools[len(tools)-1].Tool.Title != "Showing you where it is" || tools[len(tools)-1].Tool.Status != "completed" {
		t.Errorf("tools = %+v", tools)
	}
	if !strings.Contains(joinText(c, "message"), "Maintenance") {
		t.Errorf("reply = %q", joinText(c, "message"))
	}
}

func TestScreenshotModeOffKeepsOldBehaviour(t *testing.T) {
	r := newRig(t)
	r.start(t)
	if got := r.m.Snapshot().AgentName; got != "Fake Agent" {
		t.Errorf("name = %q", got)
	}
	c := r.say(t, "What do I need to work with PDFs?")
	if !strings.Contains(joinText(c, "message"), "I don't know What") {
		t.Errorf("reply = %q", joinText(c, "message"))
	}
}

func TestScreenshotModePointingTurnsKeepTheirOwnToolRows(t *testing.T) {
	r := screenshotRig(t)
	r.say(t, "How do I clean up old versions?")
	c := r.say(t, "Where do I clean up cached downloads?")
	ids := map[string]bool{}
	for _, e := range find(c, "tool") {
		ids[e.Tool.ID] = true
	}
	if len(ids) != 2 || !strings.Contains(joinText(c, "message"), "Cached downloads are in Maintenance") {
		t.Errorf("tool ids = %v; reply = %q", ids, joinText(c, "message"))
	}
}
