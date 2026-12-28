package app

import (
	"strings"
	"sync"
	"testing"
	"time"

	"mead/internal/mcpserver"
)

// window plays mead's window: it records what it is asked to show and answers
// the way the frontend does, through UIReport.
type window struct {
	mu     sync.Mutex
	shown  []UIEvent
	answer func(UIEvent) (bool, string)
}

func (w *window) attach(a *App) {
	a.ui.emit = func(e UIEvent) {
		w.mu.Lock()
		w.shown = append(w.shown, e)
		w.mu.Unlock()
		if w.answer != nil {
			ok, msg := w.answer(e)
			go a.UIReport(e.ID, ok, msg)
		}
	}
}

func (w *window) last(t *testing.T) UIEvent {
	t.Helper()
	w.mu.Lock()
	defer w.mu.Unlock()
	if len(w.shown) == 0 {
		t.Fatal("the window was asked for nothing")
	}
	return w.shown[len(w.shown)-1]
}

func TestAssistantOpensAViewAndPointsWithoutApproval(t *testing.T) {
	e := newChatEnv(t, mcpserver.DefaultPermissions())
	w := &window{answer: func(UIEvent) (bool, string) { return true, "Opened the view." }}
	w.attach(e.app)
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "uiopen updates")
	if got := chatText(c); !strings.Contains(got, "Opened the view.") {
		t.Errorf("reply = %q", got)
	}
	if ev := w.last(t); ev.Action != mcpserver.UIOpenView || ev.Target != "updates" {
		t.Errorf("window was asked %+v", ev)
	}
	c = e.send(t, "uipoint updates-upgrade-all Click here to review first")
	if tool := lastTool(c); tool.Status != "completed" {
		t.Errorf("tool = %+v", tool)
	}
	if ev := w.last(t); ev.Action != mcpserver.UIPoint || ev.Target != "updates-upgrade-all" || ev.Tip != "Click here to review first" {
		t.Errorf("window was asked %+v", ev)
	}
	e.mu.Lock()
	asked := len(e.asked)
	e.mu.Unlock()
	if asked != 0 || e.jobs.joined() != "" {
		t.Errorf("pointing asked for approval %d times or ran %q", asked, e.jobs.joined())
	}
}

func TestAssistantUIPassesOnWhatTheWindowCouldNotShow(t *testing.T) {
	e := newChatEnv(t, mcpserver.DefaultPermissions())
	w := &window{answer: func(UIEvent) (bool, string) {
		return false, "That control isn't on screen: it needs a package dialog open."
	}}
	w.attach(e.app)
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "uipoint detail-install")
	if got := chatText(c); !strings.Contains(got, "needs a package dialog open") {
		t.Errorf("reply = %q", got)
	}
}

func TestAssistantUIWhenTheWindowIsClosed(t *testing.T) {
	e := newChatEnv(t, mcpserver.DefaultPermissions())
	e.app.ui.wait = 200 * time.Millisecond
	(&window{}).attach(e.app) // never answers
	if err := e.app.AssistantStart(""); err != nil {
		t.Fatal(err)
	}
	c := e.send(t, "uipoint nav-updates")
	if got := chatText(c); !strings.Contains(got, "window didn't answer") {
		t.Errorf("reply = %q", got)
	}
	e.app.ui.mu.Lock()
	left := len(e.app.ui.waiting)
	e.app.ui.mu.Unlock()
	if left != 0 {
		t.Errorf("%d unanswered requests are still waiting", left)
	}
}

func TestAssistantUIRefusesUnknownTargetsAndHonoursTheSwitch(t *testing.T) {
	e := newChatEnv(t, mcpserver.DefaultPermissions())
	w := &window{answer: func(UIEvent) (bool, string) { return true, "ok" }}
	w.attach(e.app)
	// The bridge checks by itself too, whatever the MCP server let through.
	for _, req := range []mcpserver.ChangeRequest{
		{Action: mcpserver.UIOpenView, Name: "updates-upgrade-all"},
		{Action: mcpserver.UIPoint, Name: "no-such-control"},
	} {
		if res := e.app.assistantUI(t.Context(), req); res.Done || res.Message == "" {
			t.Errorf("%+v = %+v", req, res)
		}
	}
	if len(w.shown) != 0 {
		t.Errorf("an unknown target reached the window: %v", w.shown)
	}
	off := mcpserver.DefaultPermissions()
	off.Tools[mcpserver.UIPoint] = false
	if err := mcpserver.SavePermissions(mcpserver.PermissionsFile(), off); err != nil {
		t.Fatal(err)
	}
	res := e.app.assistantChange(t.Context(), mcpserver.ChangeRequest{Action: mcpserver.UIPoint, Name: "nav-updates"})
	if res.Done || !strings.Contains(res.Message, "hasn't allowed") || len(w.shown) != 0 {
		t.Errorf("switched off = %+v, shown %v", res, w.shown)
	}
}

func TestAssistantAskNeedsTheChatOn(t *testing.T) {
	e := newChatEnv(t, mcpserver.DefaultPermissions())
	if err := e.app.store.SetAssistant(false, "claude"); err != nil {
		t.Fatal(err)
	}
	if err := e.app.AssistantAsk("hello", "view: Installed"); err == nil {
		t.Error("AssistantAsk worked with the chat off")
	}
}

func TestUIReportForAnUnknownRequestIsIgnored(t *testing.T) {
	var a App
	a.UIReport(99, true, "late") // must not panic or block
}

func TestScreenLinesAreCleanedBeforeTheAgentSeesThem(t *testing.T) {
	got := cleanScreenLines("view: Updates\nerrors showing:\n- failed with token ghp_abcdefghijklmnopqrstuvwxyz0123\x1b[31m red")
	if strings.Contains(got, "ghp_") || strings.Contains(got, "\x1b") || !strings.HasPrefix(got, "view: Updates\n") {
		t.Errorf("cleanScreenLines = %q", got)
	}
}
