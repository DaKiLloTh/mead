// Package mcpserver lets AI assistants such as Claude ask mead about this Mac's
// Homebrew packages, over MCP (the Model Context Protocol). `mead --mcp` runs it
// on standard input and output, so it only talks to the assistant that started
// it, on this Mac.
//
// It reads mead's own data (snoozes, favorites, tags and notes) but never
// writes it: the app keeps that file in memory and would overwrite a change
// made here. Installing, upgrading and uninstalling only work while the user has
// turned that on in Settings (see Permissions).
package mcpserver

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Flag starts mead as an MCP server.
const Flag = "--mcp"

// Backend is what the tools ask. Real runs Homebrew; tests use a fake.
type Backend interface {
	Installed(ctx context.Context) ([]Package, error)
	Outdated(ctx context.Context) ([]Update, error)
	Search(ctx context.Context, query string) ([]Package, error)
	Info(ctx context.Context, name string, cask bool) (*Details, error)
	Vulnerable(ctx context.Context) ([]Vulnerable, error)
	Verify(ctx context.Context) (*Verification, error)
	Broken(ctx context.Context) ([]Broken, error)
	Health(ctx context.Context) (*Health, error)
	// Change runs install, upgrade or uninstall, and returns what Homebrew said.
	Change(ctx context.Context, action, name string, cask bool) (string, error)
	ChangesAllowed() bool
}

// Package is an installed or found package.
type Package struct {
	Name        string   `json:"name"`
	Cask        bool     `json:"cask"`
	Version     string   `json:"version,omitempty"`
	Description string   `json:"description,omitempty"`
	Outdated    bool     `json:"outdated,omitempty"`
	Pinned      bool     `json:"pinned,omitempty"`
	Favorite    bool     `json:"favorite,omitempty"`
	Tags        []string `json:"tags,omitempty"`
}

// Update is an outdated package.
type Update struct {
	Name      string `json:"name"`
	Cask      bool   `json:"cask"`
	Installed string `json:"installed"`
	Latest    string `json:"latest"`
	Pinned    bool   `json:"pinned,omitempty"`
	// Snoozed means the user has chosen to wait for this one.
	Snoozed bool `json:"snoozed,omitempty"`
}

// Details is one package, with what the user has written about it.
type Details struct {
	Package
	Homepage     string   `json:"homepage,omitempty"`
	License      string   `json:"license,omitempty"`
	Installed    bool     `json:"installed"`
	Dependencies []string `json:"dependencies,omitempty"`
	Caveats      string   `json:"caveats,omitempty"`
	Note         string   `json:"note,omitempty"`
}

// Vulnerable is an installed formula with known vulnerabilities.
type Vulnerable struct {
	Name     string   `json:"name"`
	Version  string   `json:"version"`
	Advisory []string `json:"advisories"`
}

// Verification is how many formulae match Homebrew's signed build records.
type Verification struct {
	Verified int      `json:"verified"`
	Failed   []string `json:"failed,omitempty"`
	// NotChecked couldn't be: from other taps, built from source, or offline.
	NotChecked []string `json:"notChecked,omitempty"`
}

// Broken is a formula missing a library it needs.
type Broken struct {
	Name    string   `json:"name"`
	Missing []string `json:"missing"`
}

// Health is a summary of the Homebrew install.
type Health struct {
	Homebrew   string `json:"homebrew"`
	Formulae   int    `json:"formulae"`
	Casks      int    `json:"casks"`
	Outdated   int    `json:"outdated"`
	Deprecated int    `json:"deprecated"`
	Disabled   int    `json:"disabled"`
	Pinned     int    `json:"pinned"`
}

// ErrChangesOff is the answer to a change while the user hasn't allowed them.
var ErrChangesOff = errors.New(`mead only lets assistants install, upgrade or uninstall when "Let assistants make changes" is on in mead's Settings, under AI assistants. Ask the user to turn it on, or to make this change in mead`)

type nameArgs struct {
	Name string `json:"name" jsonschema:"the formula or cask name, such as wget or firefox"`
	Cask bool   `json:"cask,omitempty" jsonschema:"true for a cask (an app), false for a formula"`
}

type queryArgs struct {
	Query string `json:"query" jsonschema:"words to search package names for"`
}

type none struct{}

// asJSON is a tool's answer, for assistants that read text.
func asJSON(v any) (*mcp.CallToolResult, any, error) {
	raw, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return nil, nil, err
	}
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: string(raw)}}}, nil, nil
}

func readOnly(name, description string) *mcp.Tool {
	return &mcp.Tool{Name: name, Description: description, Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true}}
}

// New returns a server with mead's tools.
func New(b Backend, version string) *mcp.Server {
	s := mcp.NewServer(&mcp.Implementation{Name: "mead", Title: "mead", Version: version}, &mcp.ServerOptions{
		Instructions: "mead manages Homebrew on this Mac. Use it to see what's installed, what needs updating (leaving out what the user snoozed), " +
			"security problems, and to read the user's own notes and tags. Changes only work if the user has allowed them in mead.",
	})
	mcp.AddTool(s, readOnly("list_installed", "Every installed formula and cask, with version, whether it's outdated or pinned, and the user's favorites and tags."),
		func(ctx context.Context, _ *mcp.CallToolRequest, _ none) (*mcp.CallToolResult, any, error) {
			return answer(b.Installed(ctx))
		})
	mcp.AddTool(s, readOnly("list_updates", "Outdated packages. Snoozed ones are marked: the user chose to wait for those, so don't suggest upgrading them unless asked."),
		func(ctx context.Context, _ *mcp.CallToolRequest, _ none) (*mcp.CallToolResult, any, error) {
			return answer(b.Outdated(ctx))
		})
	mcp.AddTool(s, readOnly("search", "Search Homebrew's formulae and casks by name."),
		func(ctx context.Context, _ *mcp.CallToolRequest, a queryArgs) (*mcp.CallToolResult, any, error) {
			if strings.TrimSpace(a.Query) == "" {
				return nil, nil, errors.New("give some words to search for")
			}
			return answer(b.Search(ctx, a.Query))
		})
	mcp.AddTool(s, readOnly("package_info", "One package's details: description, version, homepage, license, dependencies, caveats, and the user's note, tags and favorite."),
		func(ctx context.Context, _ *mcp.CallToolRequest, a nameArgs) (*mcp.CallToolResult, any, error) {
			return answer(b.Info(ctx, a.Name, a.Cask))
		})
	mcp.AddTool(s, readOnly("check_vulnerabilities", "Installed formulae with known, unfixed vulnerabilities, from OSV.dev through Homebrew's brew vulns. Takes a little while."),
		func(ctx context.Context, _ *mcp.CallToolRequest, _ none) (*mcp.CallToolResult, any, error) {
			return answer(b.Vulnerable(ctx))
		})
	mcp.AddTool(s, readOnly("verify_packages", "Checks installed formulae against Homebrew's signed build records (brew verify), to show nothing was tampered with."),
		func(ctx context.Context, _ *mcp.CallToolRequest, _ none) (*mcp.CallToolResult, any, error) {
			return answer(b.Verify(ctx))
		})
	mcp.AddTool(s, readOnly("find_broken_packages", `Formulae missing a library they need, the usual cause of "Library not loaded" after an upgrade. Reinstalling fixes them.`),
		func(ctx context.Context, _ *mcp.CallToolRequest, _ none) (*mcp.CallToolResult, any, error) {
			return answer(b.Broken(ctx))
		})
	mcp.AddTool(s, readOnly("homebrew_health", "A summary: Homebrew's version, how many formulae and casks are installed, outdated, deprecated, disabled and pinned."),
		func(ctx context.Context, _ *mcp.CallToolRequest, _ none) (*mcp.CallToolResult, any, error) {
			return answer(b.Health(ctx))
		})
	for _, action := range []string{"install", "upgrade", "uninstall"} {
		mcp.AddTool(s, &mcp.Tool{
			Name:        action,
			Description: fmt.Sprintf("%s a formula or cask with Homebrew. Only works if the user has allowed changes in mead's Settings.", strings.ToUpper(action[:1])+action[1:]),
			Annotations: &mcp.ToolAnnotations{DestructiveHint: ptr(action == "uninstall")},
		}, func(ctx context.Context, _ *mcp.CallToolRequest, a nameArgs) (*mcp.CallToolResult, any, error) {
			if !b.ChangesAllowed() {
				return nil, nil, ErrChangesOff
			}
			out, err := b.Change(ctx, action, a.Name, a.Cask)
			if err != nil {
				return nil, nil, err
			}
			return asJSON(map[string]string{"done": action + " " + a.Name, "homebrew": lastLines(out, 20)})
		})
	}
	return s
}

func answer[T any](v T, err error) (*mcp.CallToolResult, any, error) {
	if err != nil {
		return nil, nil, err
	}
	return asJSON(v)
}

func ptr[T any](v T) *T { return &v }

// lastLines keeps the end of Homebrew's output, where its summary is.
func lastLines(s string, n int) string {
	lines := strings.Split(strings.TrimSpace(s), "\n")
	if len(lines) > n {
		lines = lines[len(lines)-n:]
	}
	return strings.Join(lines, "\n")
}

// Run serves on standard input and output until the assistant disconnects.
func Run(ctx context.Context, b Backend, version string) error {
	return New(b, version).Run(ctx, &mcp.StdioTransport{})
}
