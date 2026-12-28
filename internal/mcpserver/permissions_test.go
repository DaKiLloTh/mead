package mcpserver

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"mead/internal/redact"
)

func TestJobLogStartsOff(t *testing.T) {
	if DefaultPermissions().Allows(JobLog) {
		t.Error("job_log is on by default")
	}
	if got := DefaultPermissions().WithDefaults().Tools[JobLog]; got {
		t.Error("Settings would show job_log on")
	}
}

func TestOldJobLogSwitchIsReset(t *testing.T) {
	path := filepath.Join(t.TempDir(), "assistants.json")
	// Saved by Settings before job_log became opt-in: the switch is on
	// though the user never chose it.
	_ = os.WriteFile(path, []byte(`{"enabled":true,"tools":{"job_log":true,"search":true,"install":true}}`), 0o600)
	p := LoadPermissions(path)
	if p.Allows(JobLog) || !p.Allows("install") || !p.Allows("search") {
		t.Errorf("old file = %+v", p)
	}
	// A choice saved since then is kept.
	p.Tools[JobLog] = true
	if err := SavePermissions(path, p); err != nil {
		t.Fatal(err)
	}
	if !LoadPermissions(path).Allows(JobLog) {
		t.Error("a new choice was reset")
	}
}

func TestPrivateToolsStartOff(t *testing.T) {
	p := DefaultPermissions()
	if p.Allows("list_leftovers") || !p.Allows("disk_usage") || p.Allows("install") {
		t.Error("wrong defaults")
	}
	if p.Allows("cleanup_suggestions") {
		t.Error("what the user has used is private, so it starts off")
	}
	p.Tools["list_leftovers"] = true
	if !p.Allows("list_leftovers") {
		t.Error("couldn't turn it on")
	}
	all := DefaultPermissions().WithDefaults()
	if len(all.Tools) != len(ReadTools)+len(ChangeTools) || all.Tools["list_leftovers"] || !all.Tools["disk_usage"] || all.Tools["install"] {
		t.Errorf("WithDefaults = %v", all.Tools)
	}
	off := Permissions{Tools: map[string]bool{"install": true}}.WithDefaults()
	if !off.Tools["disk_usage"] || !off.Tools["install"] || off.Tools["list_leftovers"] || off.Enabled {
		t.Errorf("with assistants off, the switches still show what they'd allow: %v", off.Tools)
	}
}

func TestTildeHome(t *testing.T) {
	for in, want := range map[string]string{
		`"/Users/dan/Library/Caches/x"`: `"~/Library/Caches/x"`,
		`"/Users/dan"`:                  `"~"`,
		`"/Users/danny/x"`:              `"/Users/danny/x"`,
		`"/Applications/A.app"`:         `"/Applications/A.app"`,
	} {
		if got := tildeHome(in, "/Users/dan/"); got != want {
			t.Errorf("%s = %s", in, got)
		}
	}
	if tildeHome(`"/x"`, "/") != `"/x"` {
		t.Error("a home of / changed the text")
	}
}

// The GitHub token the user saved in mead never leaves in an assistant's answer,
// whatever tool the answer is from.
func TestAnswersNeverCarryTheSavedGitHubToken(t *testing.T) {
	const saved = "a-token-that-looks-like-nothing-99"
	redact.SetSecret(saved)
	t.Cleanup(func() { redact.SetSecret("") })
	res, _, err := asJSON(map[string]string{
		"note": "curl said " + saved,
		"env":  "HOMEBREW_GITHUB_API_TOKEN=ghp_" + strings.Repeat("Ab1Cd2Ef", 5),
	})
	if err != nil {
		t.Fatal(err)
	}
	text := res.Content[0].(*mcp.TextContent).Text
	if strings.Contains(text, saved) || strings.Contains(text, "ghp_") {
		t.Errorf("a token left in the answer: %s", text)
	}
}
