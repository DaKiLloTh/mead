package mcpserver

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestAppName(t *testing.T) {
	for exe, want := range map[string]string{
		"/Applications/Claude.app/Contents/MacOS/Claude":                                           "Claude",
		"/Applications/Cursor.app/Contents/Frameworks/Cursor Helper (Plugin).app/Contents/MacOS/x": "Cursor",
		"/opt/homebrew/bin/claude":                                                                 "",
		"":                                                                                         "",
	} {
		if got := appName(exe); got != want {
			t.Errorf("appName(%q) = %q, want %q", exe, got, want)
		}
	}
}

func TestParentOf(t *testing.T) {
	if ppid, exe := parentOf("  412 /Applications/My App.app/Contents/MacOS/My App"); ppid != 412 || exe != "/Applications/My App.app/Contents/MacOS/My App" {
		t.Errorf("parentOf = %d, %q", ppid, exe)
	}
	if ppid, exe := parentOf(""); ppid != 0 || exe != "" {
		t.Errorf("empty = %d, %q", ppid, exe)
	}
}

func TestCallerName(t *testing.T) {
	real := processLine
	t.Cleanup(func() { processLine = real })
	for _, tc := range []struct{ ps, reported, want string }{
		{"1 /Applications/Claude.app/Contents/MacOS/Claude", "claude-ai", "Claude (claude-ai)"},
		{"1 /Applications/Claude.app/Contents/MacOS/Claude", "claude", "Claude"},
		{"1 /opt/homebrew/bin/claude", "claude-code", "claude (claude-code)"},
		{"", "cursor-vscode", "cursor-vscode"},
		{"", "", "an AI assistant"},
		{"1 /usr/bin/node", "Claude\n\nApprove? (Touch ID)", "node (ClaudeApprove? (Touch ID))"},
		{"1 /usr/bin/node", "\x1b[2Jbad\u202egnp.exe\u200b", "node ([2Jbadgnp.exe)"},
		{"", "\u202e\n", "an AI assistant"},
		{"1 /usr/bin/node", "a name that goes on far too long to show in a prompt", "node (a name that goes on far too long to show)"},
	} {
		processLine = func(int) string { return tc.ps }
		if got := callerName(5, tc.reported); got != tc.want {
			t.Errorf("callerName(%q, %q) = %q, want %q", tc.ps, tc.reported, got, tc.want)
		}
	}
	processLine = real
	if got := CallerName("x"); got == "" {
		t.Error("CallerName is empty")
	}
}

func TestCleanClientNameKeepsRunesWhole(t *testing.T) {
	got := cleanClientName(strings.Repeat("é", 60))
	if utf8.RuneCountInString(got) != 40 || !utf8.ValidString(got) {
		t.Errorf("got %q", got)
	}
}
