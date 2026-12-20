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
	// AllowChanges lets assistants install, upgrade and uninstall.
	AllowChanges bool `json:"allowChanges"`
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
		Path:         exe,
		Command:      mcpCommand(exe),
		AllowChanges: mcpserver.LoadPermissions(mcpserver.PermissionsFile()).AllowChanges,
	}
}

// SetAssistantChanges turns on or off letting assistants make changes.
func (a *App) SetAssistantChanges(allow bool) error {
	return mcpserver.SavePermissions(mcpserver.PermissionsFile(), mcpserver.Permissions{AllowChanges: allow})
}

// CopyText puts text on the clipboard.
func (a *App) CopyText(text string) bool {
	return application.Get().Clipboard.SetText(text)
}
