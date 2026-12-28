package mcpserver

import (
	"context"
	"strings"
	"testing"
)

func TestUIMapFindsControls(t *testing.T) {
	c := connect(t, newFake())
	got, isErr := call(t, c, "ui_map", map[string]any{"query": "run doctor"})
	if isErr || !strings.Contains(got, `"id": "maintenance-doctor"`) || !strings.Contains(got, "ui_point") {
		t.Errorf("ui_map = %s, %v", got, isErr)
	}
	got, _ = call(t, c, "ui_map", nil)
	if !strings.Contains(got, `"id": "nav-updates"`) || strings.Contains(got, "nav-assistant") {
		t.Errorf("view list = %s", got)
	}
	got, _ = call(t, c, "ui_map", map[string]any{"query": "zzzz"})
	if !strings.Contains(got, "Nothing matched") {
		t.Errorf("no match = %s", got)
	}
}

func TestUIOpenViewOnlyNavigates(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	if got, isErr := call(t, c, "ui_open_view", map[string]any{"view": "updates"}); isErr || !strings.Contains(got, "shown") {
		t.Errorf("open = %s, %v", got, isErr)
	}
	if len(f.ui) != 1 || f.ui[0] != "ui_open_view updates | " {
		t.Errorf("sent %v", f.ui)
	}
	// A control id, a dialog and a made-up name are not views.
	for _, bad := range []string{"updates-upgrade-all", "assistant", "nope", ""} {
		if got, isErr := call(t, c, "ui_open_view", map[string]any{"view": bad}); !isErr || !strings.Contains(got, "isn't a view") {
			t.Errorf("%q = %s, %v", bad, got, isErr)
		}
	}
	if len(f.ui) != 1 {
		t.Errorf("a bad view reached the app: %v", f.ui)
	}
}

func TestUIPointCleansTheTip(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	tip := "Click\x1b[31m here\n to review " + strings.Repeat("x", 300)
	if got, isErr := call(t, c, "ui_point", map[string]any{"id": "updates-upgrade-all", "tip": tip}); isErr {
		t.Fatalf("point = %s", got)
	}
	sent := f.ui[0]
	if !strings.HasPrefix(sent, "ui_point updates-upgrade-all | Click here to review xxx") || strings.ContainsAny(sent, "\x1b\n") {
		t.Errorf("sent %q", sent)
	}
	if n := len([]rune(strings.TrimPrefix(sent, "ui_point updates-upgrade-all | "))); n > maxTip {
		t.Errorf("tip is %d characters", n)
	}
	if got, isErr := call(t, c, "ui_point", map[string]any{"id": "made-up"}); !isErr || !strings.Contains(got, "ui_map") {
		t.Errorf("unknown id = %s, %v", got, isErr)
	}
	if len(f.ui) != 1 {
		t.Errorf("an unknown id reached the app: %v", f.ui)
	}
}

func TestUIToolsReportWhatTheWindowSaid(t *testing.T) {
	f := newFake()
	f.uiReply = &UIAnswer{Message: "That control isn't on screen: it needs a package dialog open."}
	got, isErr := call(t, connect(t, f), "ui_point", map[string]any{"id": "detail-install"})
	if isErr || !strings.Contains(got, `"done": false`) || !strings.Contains(got, "package dialog") {
		t.Errorf("point = %s, %v", got, isErr)
	}
}

func TestUIToolsCanBeTurnedOff(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	f.perms.Tools[UIPoint] = false
	if got, isErr := call(t, c, "ui_point", map[string]any{"id": "nav-updates"}); !isErr || !strings.Contains(got, "hasn't allowed") {
		t.Errorf("point while off = %s, %v", got, isErr)
	}
	if len(f.ui) != 0 {
		t.Errorf("a switched-off tool ran: %v", f.ui)
	}
}

func TestCleanTip(t *testing.T) {
	if got := CleanTip("  a \t b\n c  "); got != "a b c" {
		t.Errorf("CleanTip = %q", got)
	}
	if got := CleanTip("token ghp_abcdefghijklmnopqrstuvwxyz0123"); strings.Contains(got, "ghp_") {
		t.Errorf("a token got through: %q", got)
	}
}

func TestUIWithoutTheApp(t *testing.T) {
	// Nothing listens on this socket, so mead is not open.
	t.Setenv("HOME", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())
	r := &Real{}
	a, err := r.UI(context.Background(), UIPoint, "nav-updates", "")
	if err != nil || a.Done || !strings.Contains(a.Message, "isn't open") {
		t.Errorf("UI = %+v, %v", a, err)
	}
}
