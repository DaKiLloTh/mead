package mcpserver

import (
	"os"
	"path/filepath"
	"slices"
	"syscall"
	"testing"
	"time"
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

func TestHomebrewServerScanSkipsSpecialFiles(t *testing.T) {
	home := t.TempDir()
	if err := os.MkdirAll(filepath.Join(home, ".cursor"), 0o755); err != nil {
		t.Fatal(err)
	}
	// A FIFO would block a read forever, so it must never be opened.
	if err := syscall.Mkfifo(filepath.Join(home, ".cursor", "mcp.json"), 0o600); err != nil {
		t.Fatal(err)
	}
	// A link to a device is not a regular file either.
	if err := os.MkdirAll(filepath.Join(home, ".codex"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("/dev/zero", filepath.Join(home, ".codex", "config.toml")); err != nil {
		t.Fatal(err)
	}
	done := make(chan []string, 1)
	go func() { done <- HomebrewServerAssistants(home) }()
	select {
	case got := <-done:
		if len(got) != 0 {
			t.Errorf("got %v", got)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the scan hung on a special file")
	}
}

func TestReadConfigLimits(t *testing.T) {
	dir := t.TempDir()
	small := filepath.Join(dir, "a.json")
	_ = os.WriteFile(small, []byte(`{"a":1}`), 0o600)
	if raw, ok := readConfig(small); !ok || string(raw) != `{"a":1}` {
		t.Errorf("small file: %q, %v", raw, ok)
	}
	big := filepath.Join(dir, "big.json")
	_ = os.WriteFile(big, make([]byte, maxConfigSize+1), 0o600)
	if _, ok := readConfig(big); ok {
		t.Error("an oversized file was read")
	}
	if _, ok := readConfig(dir); ok {
		t.Error("a directory was read")
	}
	if _, ok := readConfig(filepath.Join(dir, "missing")); ok {
		t.Error("a missing file was read")
	}
	link := filepath.Join(dir, "link.json")
	_ = os.Symlink(small, link)
	if _, ok := readConfig(link); !ok {
		t.Error("a link to a regular file should still be read")
	}
}
