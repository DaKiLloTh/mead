package mcpserver

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"mead/internal/brew"
)

func TestCleanCommands(t *testing.T) {
	got, err := cleanCommands([]string{" node ", "psql", "node", "g++", "["})
	if err != nil || strings.Join(got, " ") != "node psql g++ [" {
		t.Errorf("got %v, %v", got, err)
	}
	for _, bad := range [][]string{nil, {""}, {"/etc/passwd"}, {"../x"}, {"-rf"}, {"a b"}, {"~/.ssh/id"}} {
		if got, err := cleanCommands(bad); err == nil {
			t.Errorf("%q was accepted as %v", bad, got)
		}
	}
	many := []string{}
	for i := range maxCommands + 1 {
		many = append(many, "c"+strings.Repeat("x", i))
	}
	if _, err := cleanCommands(many); err == nil || !strings.Contains(err.Error(), "up to 50") {
		t.Errorf("too many: %v", err)
	}
}

func TestCheckTools(t *testing.T) {
	prefix := t.TempDir()
	if resolved, err := filepath.EvalSymlinks(prefix); err == nil {
		prefix = resolved
	}
	file := func(parts ...string) string {
		p := filepath.Join(append([]string{prefix}, parts...)...)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, nil, 0o755); err != nil {
			t.Fatal(err)
		}
		return p
	}
	link := func(target, name string) {
		p := filepath.Join(prefix, "bin", name)
		_ = os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.Symlink(target, p); err != nil {
			t.Fatal(err)
		}
	}
	link(file("Cellar", "node@24", "24.1.0", "bin", "node"), "node")
	link(file("Cellar", "terraform", "1.9", "bin", "terraform"), "terraform")
	link(file("Caskroom", "docker-desktop", "4.5", "docker"), "docker")
	link(file("lib", "node_modules", "npm", "cli.js"), "npm")
	paths := map[string]string{"git": "/usr/bin/git", "jq": "/usr/bin/jq"}
	find := func(c string) string {
		if p := filepath.Join(prefix, "bin", c); exists(p) {
			return p
		}
		return paths[c]
	}
	got := checkTools(prefix, []string{"node", "terraform", "docker", "npm", "git", "jq", "psql", "ffmpeg", "nope"},
		map[string][]string{
			"npm": {"node", "node@24"}, "git": {"git"}, "jq": {"jq"}, "psql": {"libpq", "postgresql@17"},
			"ffmpeg": {"ffmpeg", "ffmpeg@7", "ffmpeg@6", "ffmpeg@5", "ffmpeg@4", "ffmpeg-full"},
		},
		[]brew.BrewPackage{
			{Name: "node@24", InstalledVersion: "24.1.0"}, {Name: "libpq", InstalledVersion: "17.2"}, {Name: "jq", InstalledVersion: "1.8"},
			{Name: "ffmpeg", InstalledVersion: "9", IsCask: true},
		}, find)
	bin := func(c string) string { return filepath.Join(prefix, "bin", c) }
	want := []Tool{
		{Command: "node", Status: ToolHomebrew, Package: "node@24", Version: "24.1.0", Path: bin("node")},
		{Command: "terraform", Status: ToolHomebrew, Package: "terraform", Version: "1.9", Path: bin("terraform")},
		{Command: "docker", Status: ToolHomebrew, Package: "docker-desktop", Version: "4.5", Path: bin("docker")},
		{Command: "npm", Status: ToolHomebrew, Package: "node@24", Version: "24.1.0", Path: bin("npm")},
		{Command: "git", Status: ToolElsewhere, Path: "/usr/bin/git", AvailableFrom: []string{"git"}},
		{Command: "jq", Status: ToolElsewhere, Package: "jq", Version: "1.8", Path: "/usr/bin/jq"},
		{Command: "psql", Status: ToolNotLinked, Package: "libpq", Version: "17.2"},
		{Command: "ffmpeg", Status: ToolMissing, AvailableFrom: []string{"ffmpeg", "ffmpeg@7", "ffmpeg@6", "ffmpeg@5", "ffmpeg@4"}},
		{Command: "nope", Status: ToolUnknown, AvailableFrom: nil},
	}
	for i := range want {
		if len(got[i].AvailableFrom) == 0 {
			got[i].AvailableFrom = nil
		}
		if !reflect.DeepEqual(got[i], want[i]) {
			t.Errorf("got  %+v\nwant %+v", got[i], want[i])
		}
	}
}

func exists(p string) bool { _, err := os.Stat(p); return err == nil }

func TestCommandFinder(t *testing.T) {
	prefix, home := t.TempDir(), t.TempDir()
	t.Setenv("PATH", t.TempDir())
	for path, mode := range map[string]os.FileMode{
		filepath.Join(prefix, "bin", "meadtool"): 0o755, filepath.Join(prefix, "bin", "meadnotes"): 0o644, filepath.Join(home, ".cargo", "bin", "meadcargo"): 0o755,
	} {
		_ = os.MkdirAll(filepath.Dir(path), 0o755)
		if err := os.WriteFile(path, nil, mode); err != nil {
			t.Fatal(err)
		}
	}
	find := commandFinder(prefix, home)
	if find("meadtool") == "" || find("meadcargo") == "" {
		t.Error("didn't look in Homebrew's and the user's folders")
	}
	if p := find("meadnotes"); p != "" {
		t.Errorf("a file that can't run was found: %s", p)
	}
	if p := find("meadmissing"); p != "" {
		t.Errorf("found %s", p)
	}
	t.Setenv("PATH", filepath.Join(home, ".cargo", "bin"))
	if find("meadcargo") == "" {
		t.Error("didn't look on the PATH")
	}
}

func TestCheckToolsOverMCP(t *testing.T) {
	c := connect(t, newFake())
	got, isErr := call(t, c, "check_tools", map[string]any{"commands": []string{"node", "psql"}})
	if isErr || !strings.Contains(got, `"command": "psql"`) {
		t.Errorf("got %s, %v", got, isErr)
	}
	if got, isErr := call(t, c, "check_tools", map[string]any{"commands": []string{"/etc/passwd"}}); !isErr || !strings.Contains(got, "command name") {
		t.Errorf("a path: %s, %v", got, isErr)
	}
}

func TestInstallSeveral(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	pkgs := []map[string]any{{"name": "node"}, {"name": "docker-desktop", "cask": true}, {"name": "node"}}
	got, isErr := call(t, c, "install", map[string]any{"packages": pkgs})
	if isErr || !strings.Contains(got, "install node, docker-desktop") {
		t.Errorf("got %s, %v", got, isErr)
	}
	if len(f.last.List()) != 2 || !f.last.List()[1].Cask {
		t.Errorf("sent %+v", f.last)
	}
	if got, isErr := call(t, c, "install", map[string]any{"name": "jq", "packages": pkgs}); !isErr || !strings.Contains(got, "either") {
		t.Errorf("both: %s, %v", got, isErr)
	}
	f.perms.OtherTaps = false
	before := len(f.changes)
	got, isErr = call(t, c, "install", map[string]any{"packages": []map[string]any{{"name": "jq"}, {"name": "evil/tap/x"}}})
	if !isErr || !strings.Contains(got, "tap") || len(f.changes) != before {
		t.Errorf("a tap hidden in a list: %s, %v", got, isErr)
	}
}

func TestSetupPrompt(t *testing.T) {
	ctx := context.Background()
	f := newFake()
	c := connect(t, f)
	res, err := c.GetPrompt(ctx, &mcp.GetPromptParams{Name: "set_up_project"})
	if err != nil || !strings.Contains(res.Messages[0].Content.(*mcp.TextContent).Text, "check_tools") {
		t.Fatalf("prompt = %+v, %v", res, err)
	}
	f = newFake()
	f.perms.Tools["check_tools"] = false
	if _, err := connect(t, f).GetPrompt(ctx, &mcp.GetPromptParams{Name: "set_up_project"}); err == nil {
		t.Error("offered with check_tools off")
	}
}
