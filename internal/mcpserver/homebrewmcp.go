package mcpserver

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// assistantConfigs are the files where assistants keep their MCP servers,
// under the home folder. mead only reads them.
var assistantConfigs = []struct{ Name, Path string }{
	{"Claude Code", ".claude.json"},
	{"Claude Desktop", "Library/Application Support/Claude/claude_desktop_config.json"},
	{"Cursor", ".cursor/mcp.json"},
	{"Windsurf", ".codeium/windsurf/mcp_config.json"},
	{"Gemini CLI", ".gemini/settings.json"},
	{"Codex", ".codex/config.toml"},
	{"opencode", ".config/opencode/opencode.json"},
	{"Zed", ".config/zed/settings.json"},
}

// maxConfigSize keeps a huge file from being read. Claude Code's file grows
// with every project, but a few megabytes is plenty.
const maxConfigSize = 8 << 20

// HomebrewServerAssistants names the assistants set up with Homebrew's own
// MCP server (brew mcp-server). It can install and uninstall with no
// approval from the user, unlike mead's.
func HomebrewServerAssistants(home string) []string {
	out := []string{}
	for _, c := range assistantConfigs {
		path := filepath.Join(home, c.Path)
		raw, ok := readConfig(path)
		if ok && configHasHomebrewServer(c.Path, raw) && !slices.Contains(out, c.Name) {
			out = append(out, c.Name)
		}
	}
	return out
}

// readConfig reads a config file if it's a regular file (or a link to one),
// and no more than maxConfigSize of it. A FIFO or a device such as /dev/zero
// would block or never end, so they're skipped without being opened.
func readConfig(path string) ([]byte, bool) {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxConfigSize {
		return nil, false
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, false
	}
	defer f.Close()
	// The file could have been swapped since the check.
	if info, err := f.Stat(); err != nil || !info.Mode().IsRegular() {
		return nil, false
	}
	raw, err := io.ReadAll(io.LimitReader(f, maxConfigSize+1))
	if err != nil || len(raw) > maxConfigSize {
		return nil, false
	}
	return raw, true
}

var (
	tomlBrewCommand = regexp.MustCompile(`(?m)^\s*command\s*=\s*"[^"]*\bbrew"`)
	tomlMCPServer   = regexp.MustCompile(`"mcp-server"`)
)

// configHasHomebrewServer looks for a server that runs brew mcp-server.
func configHasHomebrewServer(name string, raw []byte) bool {
	if strings.HasSuffix(name, ".toml") {
		return tomlBrewCommand.Match(raw) && tomlMCPServer.Match(raw)
	}
	var v any
	if json.Unmarshal(raw, &v) != nil {
		// Settings files can have comments, so fall back to looking at the text.
		text := string(raw)
		return strings.Contains(text, "brew mcp-server") || (strings.Contains(text, `brew"`) && strings.Contains(text, `"mcp-server"`))
	}
	return walkForBrewServer(v)
}

func walkForBrewServer(v any) bool {
	switch n := v.(type) {
	case map[string]any:
		if argvRunsHomebrewServer(serverArgv(n)) {
			return true
		}
		for _, child := range n {
			if walkForBrewServer(child) {
				return true
			}
		}
	case []any:
		for _, child := range n {
			if walkForBrewServer(child) {
				return true
			}
		}
	}
	return false
}

// serverArgv is the command a server entry runs: "command" and "args", or
// "command" as a list, as opencode writes it.
func serverArgv(n map[string]any) []string {
	var argv []string
	switch c := n["command"].(type) {
	case string:
		argv = append(argv, c)
	case []any:
		for _, x := range c {
			if s, ok := x.(string); ok {
				argv = append(argv, s)
			}
		}
	default:
		return nil
	}
	if args, ok := n["args"].([]any); ok {
		for _, x := range args {
			if s, ok := x.(string); ok {
				argv = append(argv, s)
			}
		}
	}
	return argv
}

func argvRunsHomebrewServer(argv []string) bool {
	for i, a := range argv {
		if strings.Contains(a, "brew mcp-server") {
			return true
		}
		if filepath.Base(a) == "brew" && slices.Contains(argv[i+1:], "mcp-server") {
			return true
		}
	}
	return false
}
