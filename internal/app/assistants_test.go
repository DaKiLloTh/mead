package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMCPCommand(t *testing.T) {
	if got := mcpCommand("/Applications/mead.app/Contents/MacOS/mead"); got != "/Applications/mead.app/Contents/MacOS/mead --mcp" {
		t.Errorf("mcpCommand = %q", got)
	}
	if got := mcpCommand("/Users/x/My Apps/mead.app/Contents/MacOS/mead"); got != "'/Users/x/My Apps/mead.app/Contents/MacOS/mead' --mcp" {
		t.Errorf("mcpCommand with a space = %q", got)
	}
	if got := mcpCommand("/a/it's/mead"); got != `'/a/it'\''s/mead' --mcp` {
		t.Errorf("mcpCommand with a quote = %q", got)
	}
}

func TestAssistantSetup(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	a := &App{}
	if s := a.AssistantSetup(); s.AllowChanges || !strings.HasSuffix(s.Command, " --mcp") {
		t.Errorf("AssistantSetup = %+v", s)
	}
	if err := a.SetAssistantChanges(true); err != nil {
		t.Fatal(err)
	}
	if !a.AssistantSetup().AllowChanges {
		t.Error("allowing changes didn't stick")
	}
	if _, err := os.Stat(filepath.Join(os.Getenv("HOME"), "Library", "Application Support", "mead", "assistants.json")); err != nil {
		t.Error(err)
	}
}
