package app

import (
	"os"
	"strings"
	"testing"

	"mead/internal/mcpserver"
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
	t.Setenv("XDG_CONFIG_HOME", "")
	a := &App{}
	s := a.AssistantSetup()
	if !strings.HasSuffix(s.Command, " --mcp") || s.Permissions.Allows("install") || !s.Permissions.Allows("search") || len(s.ReadTools) == 0 || len(s.ChangeTools) != 3 {
		t.Errorf("AssistantSetup = %+v", s)
	}
	if err := a.SetAssistantPermissions(mcpserver.Permissions{Enabled: true, Tools: map[string]bool{"install": true}}); err != nil {
		t.Fatal(err)
	}
	if p := a.AssistantSetup().Permissions; !p.Allows("install") || p.ShareNotes {
		t.Errorf("saved = %+v", p)
	}
	if err := a.SetAssistantPermissions(mcpserver.Permissions{}); err != nil {
		t.Fatal(err)
	}
	if p := a.AssistantSetup().Permissions; p.Allows("search") || p.Tools == nil {
		t.Errorf("all off = %+v", p)
	}
	if _, err := os.Stat(mcpserver.PermissionsFile()); err != nil {
		t.Error(err)
	}
}
