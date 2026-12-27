package mcpserver

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestConfigHasHomebrewServer(t *testing.T) {
	for _, tc := range []struct {
		name, file, text string
		want             bool
	}{
		{"claude", "a.json", `{"mcpServers":{"brew":{"command":"/opt/homebrew/bin/brew","args":["mcp-server"]}}}`, true},
		{"nested", "a.json", `{"projects":{"/x":{"mcpServers":{"h":{"command":"brew","args":["mcp-server"]}}}}}`, true},
		{"opencode list", "a.json", `{"mcp":{"h":{"type":"local","command":["brew","mcp-server"]}}}`, true},
		{"shell", "a.json", `{"mcpServers":{"h":{"command":"sh","args":["-c","brew mcp-server"]}}}`, true},
		{"mead", "a.json", `{"mcpServers":{"mead":{"command":"/Applications/mead.app/Contents/MacOS/mead","args":["--mcp"]}}}`, false},
		{"brew other command", "a.json", `{"mcpServers":{"x":{"command":"brew","args":["services","list"]}}}`, false},
		{"comments", "a.json", "// c\n{\"mcpServers\":{\"h\":{\"command\":\"brew\",\"args\":[\"mcp-server\"]}}}", true},
		{"toml", "c.toml", "[mcp_servers.h]\ncommand = \"/opt/homebrew/bin/brew\"\nargs = [\"mcp-server\"]\n", true},
		{"toml mead", "c.toml", "[mcp_servers.mead]\ncommand = \"/x/mead\"\nargs = [\"--mcp\"]\n", false},
		{"bad", "a.json", `not json`, false},
	} {
		if got := configHasHomebrewServer(tc.file, []byte(tc.text)); got != tc.want {
			t.Errorf("%s: got %v", tc.name, got)
		}
	}
}

func TestHomebrewServerAssistants(t *testing.T) {
	home := t.TempDir()
	write := func(rel, text string) {
		path := filepath.Join(home, rel)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if got := HomebrewServerAssistants(home); len(got) != 0 {
		t.Errorf("no files: %v", got)
	}
	write(".cursor/mcp.json", `{"mcpServers":{"h":{"command":"brew","args":["mcp-server"]}}}`)
	write(".codex/config.toml", "[mcp_servers.h]\ncommand = \"brew\"\nargs = [\"mcp-server\"]\n")
	write(".claude.json", `{"mcpServers":{"mead":{"command":"mead","args":["--mcp"]}}}`)
	if got := HomebrewServerAssistants(home); !slices.Equal(got, []string{"Cursor", "Codex"}) {
		t.Errorf("got %v", got)
	}
}
