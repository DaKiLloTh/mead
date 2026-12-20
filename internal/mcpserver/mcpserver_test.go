package mcpserver

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type fake struct {
	allowed bool
	err     error
	changes []string
}

func (f *fake) Installed(context.Context) ([]Package, error) {
	return []Package{{Name: "wget", Version: "1.25", Tags: []string{"net"}}}, f.err
}
func (f *fake) Outdated(context.Context) ([]Update, error) {
	return []Update{{Name: "node", Installed: "22", Latest: "24", Snoozed: true}}, f.err
}
func (f *fake) Search(_ context.Context, q string) ([]Package, error) {
	return []Package{{Name: q + "-found"}}, f.err
}
func (f *fake) Info(_ context.Context, name string, cask bool) (*Details, error) {
	return &Details{Package: Package{Name: name, Cask: cask}, Note: "keep on 1.x"}, f.err
}
func (f *fake) Vulnerable(context.Context) ([]Vulnerable, error) {
	return []Vulnerable{{Name: "curl", Advisory: []string{"CVE-1 (high)"}}}, f.err
}
func (f *fake) Verify(context.Context) (*Verification, error) {
	return &Verification{Verified: 9}, f.err
}
func (f *fake) Broken(context.Context) ([]Broken, error) {
	return []Broken{{Name: "ffmpeg", Missing: []string{"libx265.so"}}}, f.err
}
func (f *fake) Health(context.Context) (*Health, error) { return &Health{Homebrew: "5.0.0"}, f.err }
func (f *fake) Change(_ context.Context, action, name string, cask bool) (string, error) {
	f.changes = append(f.changes, action+" "+name)
	return "==> Pouring\n🍺 done", f.err
}
func (f *fake) ChangesAllowed() bool { return f.allowed }

// connect starts the server and an MCP client talking to it.
func connect(t *testing.T, b Backend) *mcp.ClientSession {
	t.Helper()
	ctx := context.Background()
	serverEnd, clientEnd := mcp.NewInMemoryTransports()
	if _, err := New(b, "1.2.3").Connect(ctx, serverEnd, nil); err != nil {
		t.Fatal(err)
	}
	client, err := mcp.NewClient(&mcp.Implementation{Name: "test"}, nil).Connect(ctx, clientEnd, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { client.Close() })
	return client
}

func call(t *testing.T, c *mcp.ClientSession, name string, args map[string]any) (string, bool) {
	t.Helper()
	res, err := c.CallTool(context.Background(), &mcp.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	return res.Content[0].(*mcp.TextContent).Text, res.IsError
}

func TestTools(t *testing.T) {
	c := connect(t, &fake{})
	tools, err := c.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, tool := range tools.Tools {
		names = append(names, tool.Name)
	}
	want := "list_installed list_updates search package_info check_vulnerabilities verify_packages find_broken_packages homebrew_health install upgrade uninstall"
	if strings.Join(names, " ") != want && len(names) != 11 {
		t.Errorf("tools = %v", names)
	}
	for _, tc := range []struct {
		tool string
		args map[string]any
		want string
	}{
		{"list_installed", nil, `"tags": [`},
		{"list_updates", nil, `"snoozed": true`},
		{"search", map[string]any{"query": "jq"}, "jq-found"},
		{"package_info", map[string]any{"name": "jq", "cask": true}, `"note": "keep on 1.x"`},
		{"check_vulnerabilities", nil, "CVE-1 (high)"},
		{"verify_packages", nil, `"verified": 9`},
		{"find_broken_packages", nil, "libx265.so"},
		{"homebrew_health", nil, `"homebrew": "5.0.0"`},
	} {
		got, isErr := call(t, c, tc.tool, tc.args)
		if isErr || !strings.Contains(got, tc.want) {
			t.Errorf("%s = %s (error %v), want %s", tc.tool, got, isErr, tc.want)
		}
	}
}

func TestSearchNeedsWords(t *testing.T) {
	got, isErr := call(t, connect(t, &fake{}), "search", map[string]any{"query": "  "})
	if !isErr || !strings.Contains(got, "words") {
		t.Errorf("empty search = %s, %v", got, isErr)
	}
}

func TestErrorsReachTheAssistant(t *testing.T) {
	got, isErr := call(t, connect(t, &fake{err: errors.New("brew is busy")}), "list_installed", nil)
	if !isErr || !strings.Contains(got, "brew is busy") {
		t.Errorf("got %s, %v", got, isErr)
	}
}

func TestChangesNeedPermission(t *testing.T) {
	f := &fake{}
	c := connect(t, f)
	got, isErr := call(t, c, "install", map[string]any{"name": "jq"})
	if !isErr || !strings.Contains(got, "Let assistants make changes") || len(f.changes) != 0 {
		t.Errorf("without permission: %s, %v, %v", got, isErr, f.changes)
	}
	f.allowed = true
	for _, action := range []string{"install", "upgrade", "uninstall"} {
		got, isErr = call(t, c, action, map[string]any{"name": "jq"})
		if isErr || !strings.Contains(got, "done") {
			t.Errorf("%s: %s, %v", action, got, isErr)
		}
	}
	if strings.Join(f.changes, ",") != "install jq,upgrade jq,uninstall jq" {
		t.Errorf("changes = %v", f.changes)
	}
	f.err = errors.New("no such formula")
	if got, isErr = call(t, c, "install", map[string]any{"name": "nope"}); !isErr || !strings.Contains(got, "no such formula") {
		t.Errorf("failed change = %s, %v", got, isErr)
	}
}

func TestLastLines(t *testing.T) {
	if got := lastLines("a\nb\nc\n", 2); got != "b\nc" {
		t.Errorf("lastLines = %q", got)
	}
	if got := lastLines("a", 5); got != "a" {
		t.Errorf("lastLines = %q", got)
	}
}

func TestPermissions(t *testing.T) {
	path := filepath.Join(t.TempDir(), "mead", "assistants.json")
	if LoadPermissions(path).AllowChanges {
		t.Error("a missing file allowed changes")
	}
	if err := SavePermissions(path, Permissions{AllowChanges: true}); err != nil {
		t.Fatal(err)
	}
	if !LoadPermissions(path).AllowChanges {
		t.Error("saved permission wasn't read back")
	}
	if !strings.HasSuffix(PermissionsFile(), filepath.Join("mead", "assistants.json")) {
		t.Errorf("PermissionsFile = %q", PermissionsFile())
	}
	if (&Real{Permissions: path}).ChangesAllowed() != true {
		t.Error("Real didn't read the file")
	}
}

func TestVersionFromPlist(t *testing.T) {
	dir := t.TempDir()
	plist := filepath.Join(dir, "Info.plist")
	if got := versionFromPlist(plist); got != "dev" {
		t.Errorf("missing plist = %q", got)
	}
	_ = os.WriteFile(plist, []byte("<key>CFBundleShortVersionString</key>\n\t<string>2.7.0</string>"), 0o644)
	if got := versionFromPlist(plist); got != "2.7.0" {
		t.Errorf("version = %q", got)
	}
	if AppVersion() == "" {
		t.Error("AppVersion is empty")
	}
}
