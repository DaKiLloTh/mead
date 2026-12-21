package app

import (
	"context"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/approve"
	"mead/internal/brew"
	"mead/internal/mcpserver"
	"mead/internal/store"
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

// approving lets one approval prompt show at a time.
var approving sync.Mutex

// startAssistantJob runs an approved change as an ordinary job. A variable so
// tests don't run brew.
var startAssistantJob = func(a *App, title string, onDone func(bool), args ...string) {
	a.jobs.StartTracked(title, onDone, args...)
}

// startAssistantBridge answers assistants' change requests (see
// internal/mcpserver/bridge.go). Only mead's own MCP server may ask, and the
// person approves every change with Touch ID or their password.
func (a *App) startAssistantBridge(ctx context.Context) {
	l, err := mcpserver.Listen(mcpserver.SocketPath())
	if err != nil {
		log.Printf("assistants: %v", err)
		return
	}
	self, _ := os.Executable()
	go mcpserver.Serve(ctx, l, func(exe string) bool { return sameProgram(exe, self) }, a.assistantChange)
}

// sameProgram reports whether two paths are the same program file.
func sameProgram(a, b string) bool {
	if a == "" || b == "" {
		return false
	}
	ra, errA := filepath.EvalSymlinks(a)
	rb, errB := filepath.EvalSymlinks(b)
	return errA == nil && errB == nil && ra == rb
}

// assistantChangeArgs is the brew command for a change, with the cask folder
// the user chose in mead.
func assistantChangeArgs(action, name string, cask bool, caskAppDir string) ([]string, error) {
	if !slices.Contains(mcpserver.ChangeTools, action) {
		return nil, fmt.Errorf("mead can't %s", action)
	}
	if err := brew.ValidName(name); err != nil {
		return nil, err
	}
	args := []string{action}
	if cask {
		args = append(args, "--cask")
		if action != "uninstall" {
			args = append(args, caskAppDirFlag(caskAppDir)...)
		}
	}
	return append(args, name), nil
}

// approvalReason finishes the prompt's "mead is trying to …".
func approvalReason(req mcpserver.ChangeRequest) string {
	kind := "formula"
	if req.Cask {
		kind = "app"
	}
	return fmt.Sprintf("%s the %s %s, because %s asked", req.Action, kind, req.Name, req.Client)
}

// assistantChange checks a request against the user's settings, asks them to
// approve it, then runs it as an ordinary job they can watch.
func (a *App) assistantChange(ctx context.Context, req mcpserver.ChangeRequest) mcpserver.ChangeResult {
	refuse := func(msg string) mcpserver.ChangeResult { return mcpserver.ChangeResult{Message: msg} }
	p := mcpserver.LoadPermissions(mcpserver.PermissionsFile())
	if !p.Allows(req.Action) {
		return refuse(fmt.Sprintf("The user hasn't allowed assistants to %s. They can turn it on in mead's Settings, under AI assistants.", req.Action))
	}
	if strings.Contains(req.Name, "/") && !p.OtherTaps {
		return refuse("The user hasn't allowed packages from other taps.")
	}
	args, err := assistantChangeArgs(req.Action, req.Name, req.Cask, a.store.CaskAppDir())
	if err != nil {
		return refuse(err.Error())
	}
	if req.Client == "" {
		req.Client = "an AI assistant"
	}

	approving.Lock()
	ok, err := approve.Ask(approvalReason(req))
	approving.Unlock()
	switch {
	case err != nil:
		return refuse(err.Error())
	case !ok:
		return refuse(fmt.Sprintf("The user didn't approve this, so mead didn't %s %s.", req.Action, req.Name))
	}

	done := make(chan bool, 1)
	title := fmt.Sprintf("%s %s (asked by %s)", strings.ToUpper(req.Action[:1])+req.Action[1:], req.Name, req.Client)
	startAssistantJob(a, title, func(success bool) {
		a.store.AppendHistory(store.HistoryEntry{
			Time: time.Now().Format(time.RFC3339), Action: req.Action, Name: req.Name,
			IsCask: req.Cask, Success: success, Via: req.Client,
		})
		done <- success
	}, args...)
	select {
	case success := <-done:
		if success {
			return mcpserver.ChangeResult{Done: true, Message: fmt.Sprintf("The user approved it and mead did %s %s.", req.Action, req.Name)}
		}
		return refuse(fmt.Sprintf("The user approved it, but Homebrew couldn't %s %s. The output is in mead.", req.Action, req.Name))
	case <-ctx.Done():
		return refuse("mead quit before it finished.")
	}
}
