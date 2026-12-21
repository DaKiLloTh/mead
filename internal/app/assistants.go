package app

import (
	"os"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/mcpserver"
)

// AssistantSetup is what the AI assistants card in Settings shows.
type AssistantSetup struct {
	// Path is mead's program, for assistants configured with JSON.
	Path string `json:"path"`
	// Command starts mead as an MCP server, for a terminal.
	Command string `json:"command"`
	// Permissions is what the user lets assistants do.
	Permissions mcpserver.Permissions `json:"permissions"`
	// ReadTools and ChangeTools are the tools, for the switches.
	ReadTools   []string `json:"readTools"`
	ChangeTools []string `json:"changeTools"`
}

// mcpCommand is how an assistant starts this copy of mead, quoted for a shell
// if the path has spaces.
func mcpCommand(exe string) string {
	if strings.ContainsAny(exe, " '\"") {
		exe = "'" + strings.ReplaceAll(exe, "'", `'\''`) + "'"
	}
	return exe + " " + mcpserver.Flag
}

// AssistantSetup says how to connect an assistant to mead.
func (a *App) AssistantSetup() AssistantSetup {
	exe, err := os.Executable()
	if err != nil {
		exe = "/Applications/mead.app/Contents/MacOS/mead"
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	return AssistantSetup{
		Path:        exe,
		Command:     mcpCommand(exe),
		Permissions: mcpserver.LoadPermissions(mcpserver.PermissionsFile()),
		ReadTools:   mcpserver.ReadTools,
		ChangeTools: mcpserver.ChangeTools,
	}
}

// SetAssistantPermissions saves what assistants may do.
func (a *App) SetAssistantPermissions(p mcpserver.Permissions) error {
	if p.Tools == nil {
		p.Tools = map[string]bool{}
	}
	return mcpserver.SavePermissions(mcpserver.PermissionsFile(), p)
}

// CopyText puts text on the clipboard.
func (a *App) CopyText(text string) bool {
	return application.Get().Clipboard.SetText(text)
}
