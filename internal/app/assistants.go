package app

import (
	"context"
	"errors"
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
	"mead/internal/jobs"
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
	// HomebrewServer names the assistants that are also set up with Homebrew's
	// own MCP server, which changes things with no approval.
	HomebrewServer []string `json:"homebrewServer"`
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
	exe := meadProgram()
	return AssistantSetup{
		Path:           exe,
		Command:        mcpCommand(exe),
		Permissions:    mcpserver.LoadPermissions(mcpserver.PermissionsFile()).WithDefaults(),
		ReadTools:      mcpserver.ReadTools,
		ChangeTools:    mcpserver.ChangeTools,
		HomebrewServer: homebrewServerAssistants(),
	}
}

// homebrewServerAssistants reads the assistants' config files. A variable for tests.
var homebrewServerAssistants = func() []string {
	home, err := os.UserHomeDir()
	if err != nil {
		return []string{}
	}
	return mcpserver.HomebrewServerAssistants(home)
}

// AssistantActivity is what assistants asked mead lately, newest first.
func (a *App) AssistantActivity() []mcpserver.Activity {
	return mcpserver.ReadActivity(mcpserver.ActivityFile())
}

// ClearAssistantActivity empties that list.
func (a *App) ClearAssistantActivity() error {
	return mcpserver.ClearActivity(mcpserver.ActivityFile())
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

// approving lets one approval prompt show at a time, and guards lastRefusal.
var approving sync.Mutex

// lastRefusal is when the user last said no. For refusalPause after it,
// assistants can't ask again, so a misled one can't keep prompting.
var (
	lastRefusal  time.Time
	refusalPause = 2 * time.Minute
)

// packageTap is the tap a package comes from, such as homebrew/core. A
// variable for tests.
var packageTap = func(ctx context.Context, name string, cask bool) (string, error) {
	p, err := brew.GetInfo(ctx, name, cask)
	if err != nil {
		return "", err
	}
	return p.Tap, nil
}

// officialTap is whether a tap is Homebrew's own.
func officialTap(tap string) bool {
	return tap == "homebrew/core" || tap == "homebrew/cask"
}

// startAssistantJob runs an approved change as an ordinary job. A variable so
// tests don't run brew.
//
// notRun is called, instead of onDone, if the job ends without ever starting
// because it was cancelled while it waited, or mead quit.
var startAssistantJob = func(a *App, title string, onDone func(bool), notRun func(reason string), args ...string) {
	id := a.jobs.StartTracked(title, onDone, args...)
	a.jobs.OnNotRun(id, notRun)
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
	return assistantChangeArgsWith(action, name, cask, caskAppDir, nil)
}

// assistantChangeArgsWith is assistantChangeArgs with brew options an install
// may take, which are checked against the same list as the app's own.
func assistantChangeArgsWith(action, name string, cask bool, caskAppDir string, options []string) ([]string, error) {
	if !slices.Contains(mcpserver.ChangeTools, action) && action != mcpserver.Download {
		return nil, fmt.Errorf("mead can't %s", action)
	}
	if err := brew.ValidName(name); err != nil {
		return nil, err
	}
	if action == mcpserver.RestartService {
		return []string{"services", "restart", name}, nil
	}
	if action == mcpserver.Download {
		if !cask {
			return nil, errors.New("only an app can be downloaded to check")
		}
		return []string{"fetch", "--cask", name}, nil
	}
	if len(options) > 0 {
		return optionsCommandArgs(action, name, cask, caskAppDir, options)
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

// maxReason keeps the prompt short enough for macOS to show all of it. Ten
// packages in about 225 characters were checked in the real prompt.
const maxReason = 240

// changeVerb is an action in words.
func changeVerb(action string) string {
	switch action {
	case mcpserver.RestartService:
		return "restart"
	case mcpserver.InstallVersion:
		return "install"
	}
	return action
}

// approvalReason finishes the prompt's "mead is trying to …". It names every
// package, so nothing is approved unseen.
func approvalReason(req mcpserver.ChangeRequest, pkgs []mcpserver.PackageRef) string {
	if req.Action == mcpserver.RestartService {
		return fmt.Sprintf("restart the service %s and have it start at login, because %s asked", pkgs[0].Name, req.Client)
	}
	if req.Action == mcpserver.Download {
		return fmt.Sprintf("download the app %s%s to check its signature, without installing it, because %s asked", pkgs[0].Name, fromTap(pkgs[0]), req.Client)
	}
	if len(pkgs) == 1 {
		kind := "formula"
		if pkgs[0].Cask {
			kind = "app"
		}
		return fmt.Sprintf("%s the %s %s%s%s, because %s asked", req.Action, kind, pkgs[0].Name, fromTap(pkgs[0]), usingOptions(req), req.Client)
	}
	names := []string{}
	for _, p := range pkgs {
		name := p.Name + fromTap(p)
		if p.Cask {
			name += " (app)"
		}
		names = append(names, name)
	}
	return fmt.Sprintf("%s %d packages%s, because %s asked: %s", req.Action, len(pkgs), usingOptions(req), req.Client, joinAnd(names))
}

// usingOptions names the brew flags an install asked for, so the person sees
// that it compiles before approving. It is the flags as they're typed.
func usingOptions(req mcpserver.ChangeRequest) string {
	flags, err := brew.OptionFlags(req.Action, false, req.Options)
	if err != nil || len(flags) == 0 {
		return ""
	}
	return " using " + strings.Join(flags, " ")
}

// fromTap names a tap that isn't Homebrew's own, so the user sees where a
// package comes from before approving it.
func fromTap(p mcpserver.PackageRef) string {
	if p.Tap == "" || officialTap(p.Tap) || strings.HasPrefix(p.Name, p.Tap+"/") {
		return ""
	}
	return " from " + p.Tap
}

// joinAnd writes "a, b and c".
func joinAnd(names []string) string {
	if len(names) < 2 {
		return strings.Join(names, "")
	}
	return strings.Join(names[:len(names)-1], ", ") + " and " + names[len(names)-1]
}

// assistantChange checks a request against the user's settings, asks them to
// approve it, then runs it as an ordinary job they can watch.
func (a *App) assistantChange(ctx context.Context, req mcpserver.ChangeRequest) mcpserver.ChangeResult {
	refuse := func(msg string) mcpserver.ChangeResult { return mcpserver.ChangeResult{Message: msg} }
	p := mcpserver.LoadPermissions(mcpserver.PermissionsFile())
	switch {
	case req.Action == mcpserver.Download && !p.Allows("check_app_signature"):
		return refuse("The user hasn't allowed assistants to check apps. They can turn it on in mead's Settings, under AI assistants.")
	case req.Action != mcpserver.Download && !p.Allows(req.Action):
		return refuse(fmt.Sprintf("The user hasn't allowed assistants to %s. They can turn it on in mead's Settings, under AI assistants.", req.Action))
	}
	if req.Action == mcpserver.JobLog {
		return a.assistantJobLog(req)
	}
	if req.Action == mcpserver.UIOpenView || req.Action == mcpserver.UIPoint {
		return a.assistantUI(ctx, req)
	}
	approving.Lock()
	since := time.Since(lastRefusal)
	approving.Unlock()
	if since < refusalPause {
		return refuse("The user said no to a change from an assistant a moment ago, so mead won't ask again for a couple of minutes. Ask the user in the chat what they want first.")
	}
	if slices.Contains(mcpserver.DataTools, req.Action) {
		return a.assistantDataChange(req, p)
	}
	if req.Action == mcpserver.InstallVersion {
		return a.assistantInstallVersion(ctx, req)
	}
	pkgs := req.List()
	if len(pkgs) > mcpserver.MaxPackages {
		return refuse(fmt.Sprintf("That's %d packages. Ask for up to %d at a time, so the user can see them all.", len(pkgs), mcpserver.MaxPackages))
	}
	if (req.Action == mcpserver.RestartService || req.Action == mcpserver.Download) && len(pkgs) > 1 {
		return refuse("Ask for one at a time.")
	}
	if err := mcpserver.CheckOptions(req); err != nil {
		return refuse(err.Error())
	}
	verb := changeVerb(req.Action)
	commands := make([][]string, len(pkgs))
	names := make([]string, len(pkgs))
	for i, pkg := range pkgs {
		if strings.Contains(pkg.Name, "/") && !p.OtherTaps {
			return refuse("The user hasn't allowed packages from other taps.")
		}
		args, err := assistantChangeArgsWith(req.Action, pkg.Name, pkg.Cask, a.store.CaskAppDir(), req.Options)
		if err != nil {
			return refuse(err.Error())
		}
		commands[i], names[i] = args, pkg.Name
	}
	// A short name can still come from another tap, so look each one up.
	if req.Action != mcpserver.RestartService {
		for i := range pkgs {
			tap, err := packageTap(ctx, pkgs[i].Name, pkgs[i].Cask)
			if err != nil {
				return refuse(fmt.Sprintf("Homebrew couldn't find %s: %v", pkgs[i].Name, err))
			}
			if !officialTap(tap) && !p.OtherTaps {
				return refuse(fmt.Sprintf("%s comes from the tap %s, and the user hasn't allowed packages from other taps.", pkgs[i].Name, tap))
			}
			// A HEAD build runs code from a project's repository, so only
			// Homebrew's own taps get it.
			if slices.Contains(req.Options, "head") && !officialTap(tap) {
				return refuse(fmt.Sprintf("%s comes from the tap %s. head is only allowed for Homebrew's own taps.", pkgs[i].Name, tap))
			}
			pkgs[i].Tap = tap
		}
	}
	if req.Client == "" {
		req.Client = "an AI assistant"
	}
	reason := approvalReason(req, pkgs)
	if len(reason) > maxReason {
		return refuse("That's too much to show the user at once. Ask for fewer packages at a time.")
	}

	approving.Lock()
	ok, err := approve.Ask(reason)
	if err == nil && !ok {
		lastRefusal = time.Now()
	}
	approving.Unlock()
	switch {
	case err != nil:
		return refuse(err.Error())
	case !ok:
		return refuse(fmt.Sprintf("The user didn't approve this, so mead didn't %s %s.", verb, joinAnd(names)))
	}

	// One at a time, so each has its own output and History entry. A failure
	// or a cancelled job stops the rest.
	for i, pkg := range pkgs {
		success, finished, notRun := a.runAssistantJob(ctx, req, pkg, commands[i])
		if !finished {
			return refuse("mead quit before it finished.")
		}
		if !success {
			if notRun != "" {
				msg := fmt.Sprintf("The user cancelled it before it started, so mead didn't %s %s.", verb, pkg.Name)
				if i > 0 {
					msg += fmt.Sprintf(" Done before that: %s.", joinAnd(names[:i]))
				}
				if i+1 < len(names) {
					msg += fmt.Sprintf(" Not tried: %s.", joinAnd(names[i+1:]))
				}
				return refuse(msg)
			}
			msg := fmt.Sprintf("The user approved it, but Homebrew couldn't %s %s, or the user cancelled it. The output is in mead.", verb, pkg.Name)
			if i > 0 {
				msg += fmt.Sprintf(" Done before that: %s.", joinAnd(names[:i]))
			}
			if i+1 < len(names) {
				msg += fmt.Sprintf(" Not tried: %s.", joinAnd(names[i+1:]))
			}
			return refuse(msg)
		}
	}
	return mcpserver.ChangeResult{Done: true, Message: fmt.Sprintf("The user approved it and mead did %s %s.", verb, joinAnd(names))}
}

// userDataChanged tells mead's windows to reload notes, tags and snoozes. A
// variable for tests.
var userDataChanged = func() {
	if app := application.Get(); app != nil {
		app.Event.Emit("userdata:changed")
	}
}

// assistantDataChange changes mead's own data: a note, tags or a snooze.
// Snoozing needs approval, because it hides an update.
func (a *App) assistantDataChange(req mcpserver.ChangeRequest, p mcpserver.Permissions) mcpserver.ChangeResult {
	refuse := func(msg string) mcpserver.ChangeResult { return mcpserver.ChangeResult{Message: msg} }
	if len(req.Packages) > 0 {
		return refuse("Change one package at a time.")
	}
	if err := mcpserver.CheckData(p, req); err != nil {
		return refuse(err.Error())
	}
	if err := brew.ValidName(req.Name); err != nil {
		return refuse(err.Error())
	}
	if strings.Contains(req.Name, "/") && !p.OtherTaps {
		return refuse("The user hasn't allowed packages from other taps.")
	}
	if req.Client == "" {
		req.Client = "an AI assistant"
	}
	kind := "formula"
	if req.Cask {
		kind = "app"
	}
	if req.Action == mcpserver.Snooze || req.Action == mcpserver.Unsnooze {
		reason := fmt.Sprintf("snooze updates to the %s %s for %d days, because %s asked", kind, req.Name, req.Days, req.Client)
		if req.Action == mcpserver.Unsnooze {
			reason = fmt.Sprintf("stop snoozing updates to the %s %s, because %s asked", kind, req.Name, req.Client)
		}
		approving.Lock()
		ok, err := approve.Ask(reason)
		if err == nil && !ok {
			lastRefusal = time.Now()
		}
		approving.Unlock()
		switch {
		case err != nil:
			return refuse(err.Error())
		case !ok:
			return refuse("The user didn't approve this, so mead didn't change the snooze.")
		}
	}
	key := store.PkgKey(req.Name, req.Cask)
	var err error
	var done string
	switch req.Action {
	case mcpserver.SetNote:
		err, done = a.store.SetNote(key, req.Note), "saved the note on "+req.Name
		if req.Note == "" {
			done = "removed the note on " + req.Name
		}
	case mcpserver.SetTags:
		tags := []string{}
		for _, tag := range req.Tags {
			if tag = strings.TrimSpace(tag); tag != "" && !slices.Contains(tags, tag) {
				tags = append(tags, tag)
			}
		}
		err, done = a.store.SetTags(key, tags), fmt.Sprintf("set %d tags on %s", len(tags), req.Name)
	case mcpserver.Snooze:
		until := time.Now().AddDate(0, 0, req.Days)
		err, done = a.store.Snooze(key, until), fmt.Sprintf("snoozed %s until %s", req.Name, until.Format(time.DateOnly))
	case mcpserver.Unsnooze:
		err, done = a.store.Unsnooze(key), "stopped snoozing "+req.Name
	}
	if err != nil {
		return refuse("mead couldn't save it: " + err.Error())
	}
	userDataChanged()
	return mcpserver.ChangeResult{Done: true, Message: "mead " + done + "."}
}

// coreTapped is whether homebrew/core's history is on this Mac. A variable
// for tests.
var coreTapped = brew.CoreTapped

// assistantInstallVersion builds an older version the way the app does:
// fetch homebrew/core's history if it isn't there, build it, then remove the
// history again if mead fetched it.
func (a *App) assistantInstallVersion(ctx context.Context, req mcpserver.ChangeRequest) mcpserver.ChangeResult {
	refuse := func(msg string) mcpserver.ChangeResult { return mcpserver.ChangeResult{Message: msg} }
	args, err := brew.VersionInstallArgs(req.Name, req.Version)
	if err != nil {
		return refuse(err.Error())
	}
	if tap, err := packageTap(ctx, req.Name, false); err != nil {
		return refuse(fmt.Sprintf("Homebrew couldn't find %s: %v", req.Name, err))
	} else if tap != "homebrew/core" {
		return refuse(fmt.Sprintf("%s comes from %s. Only formulae from homebrew/core have older versions here.", req.Name, tap))
	}
	tapped, err := coreTapped(ctx)
	if err != nil {
		return refuse(err.Error())
	}
	if req.Client == "" {
		req.Client = "an AI assistant"
	}
	reason := fmt.Sprintf("build %s %s from source, as %s@%s, because %s asked", req.Name, req.Version, req.Name, req.Version, req.Client)
	if !tapped {
		reason = fmt.Sprintf("download Homebrew's history (about 1 GB) and build %s %s from source, as %s@%s, because %s asked", req.Name, req.Version, req.Name, req.Version, req.Client)
	}
	if len(reason) > maxReason {
		return refuse("That name is too long to show the user.")
	}
	approving.Lock()
	ok, err := approve.Ask(reason)
	if err == nil && !ok {
		lastRefusal = time.Now()
	}
	approving.Unlock()
	switch {
	case err != nil:
		return refuse(err.Error())
	case !ok:
		return refuse(fmt.Sprintf("The user didn't approve this, so mead didn't install %s %s.", req.Name, req.Version))
	}
	if !tapped {
		if success, finished, notRun := a.runJob(ctx, fmt.Sprintf("Download Homebrew's history (asked by %s)", req.Client), brew.CoreTapArgs); !finished {
			return refuse("mead quit before it finished.")
		} else if notRun != "" {
			return refuse("The user cancelled it before it started, so mead didn't download Homebrew's history or install anything.")
		} else if !success {
			return refuse("The user approved it, but Homebrew couldn't download its history, or the user cancelled it. The output is in mead.")
		}
	}
	versioned := req.Name + "@" + req.Version
	success, finished, notRun := a.runAssistantJob(ctx, req, mcpserver.PackageRef{Name: versioned}, args)
	if !tapped {
		a.runJob(ctx, "Remove Homebrew's history again", brew.CoreUntapArgs)
	}
	switch {
	case !finished:
		return refuse("mead quit before it finished.")
	case notRun != "":
		return refuse(fmt.Sprintf("The user cancelled it before it started, so mead didn't install %s.", versioned))
	case !success:
		return refuse(fmt.Sprintf("The user approved it, but Homebrew couldn't build %s, or the user cancelled it. The output is in mead.", versioned))
	}
	return mcpserver.ChangeResult{Done: true, Message: fmt.Sprintf("The user approved it and mead installed %s. It doesn't get updates.", versioned)}
}

// assistantJobLog answers a job_log request from the jobs mead has run since
// it opened. It changes nothing, so it doesn't ask for approval.
func (a *App) assistantJobLog(req mcpserver.ChangeRequest) mcpserver.ChangeResult {
	count := req.Count
	if count < 1 {
		count = 3
	}
	count = min(count, 10)
	records := []mcpserver.JobRecord{}
	// A failed-only request looks through every kept job, not just the last few.
	recent := a.jobs.Recent(count)
	if req.FailedOnly {
		recent = recent[:0:0]
		for _, e := range a.jobs.Recent(1 << 20) {
			if e.Status == "failed" && len(recent) < count {
				recent = append(recent, e)
			}
		}
	}
	for _, e := range recent {
		out := make([]string, len(e.Output))
		for i, l := range e.Output {
			out[i] = mcpserver.CleanJobText(l)
		}
		rec := mcpserver.JobRecord{
			Title: mcpserver.CleanJobText(e.Title), Started: e.Started, Status: e.Status, ExitCode: e.ExitCode,
			Error: mcpserver.CleanJobText(e.Error), Waiting: e.Waiting, Position: e.Position,
			WaitingFor: mcpserver.CleanJobText(e.WaitingFor), Queued: e.Queued, Output: out, Trimmed: e.Trimmed,
		}
		if p := e.Progress; p != nil {
			rec.Step, rec.Progress = p.Step, jobs.DescribeProgress(*p)
		}
		if x := e.Explanation; x != nil {
			rec.Explanation = &mcpserver.JobExplanation{Kind: string(x.Kind), Summary: x.Summary, Cause: x.Cause,
				NextStep: x.NextStep, Command: x.Command}
		}
		records = append(records, rec)
	}
	return mcpserver.ChangeResult{Done: true, Jobs: records}
}

// runJob runs a job that isn't recorded in History, such as fetching
// Homebrew's history. finished is false if mead quits first. notRun is set,
// with the reason, if the job ended without starting (the user cancelled it
// while it waited).
func (a *App) runJob(ctx context.Context, title string, args []string) (success, finished bool, notRun string) {
	done := make(chan bool, 1)
	gone := make(chan string, 1)
	startAssistantJob(a, title, func(success bool) { done <- success }, func(reason string) { gone <- reason }, args...)
	select {
	case success := <-done:
		return success, true, ""
	case reason := <-gone:
		return false, true, reason
	case <-ctx.Done():
		return false, false, ""
	}
}

// runAssistantJob runs one approved change and records it in History.
// finished is false if mead quits first. notRun is set, with the reason, if the
// job ended without starting.
func (a *App) runAssistantJob(ctx context.Context, req mcpserver.ChangeRequest, pkg mcpserver.PackageRef, args []string) (success, finished bool, notRun string) {
	done := make(chan bool, 1)
	gone := make(chan string, 1)
	verb := changeVerb(req.Action)
	title := fmt.Sprintf("%s %s (asked by %s)", strings.ToUpper(verb[:1])+verb[1:], pkg.Name, req.Client)
	// An upgraded formula notes its versions, so History can offer to undo it.
	upgrade := req.Action == "upgrade" && !pkg.Cask
	var before string
	if upgrade {
		before = a.versionBefore(pkg.Name)
	}
	startAssistantJob(a, title, func(success bool) {
		entry := store.HistoryEntry{
			Time: time.Now().Format(time.RFC3339), Action: verb, Name: pkg.Name,
			IsCask: pkg.Cask, Success: success, Via: req.Client,
		}
		if upgrade {
			after, _ := installedVersions(a.ctx, []string{pkg.Name})
			v := upgradeEntry(pkg.Name, success, before, after[pkg.Name])
			entry.From, entry.To = v.From, v.To
		}
		a.store.AppendHistory(entry)
		done <- success
	}, func(reason string) { gone <- reason }, args...)
	select {
	case success := <-done:
		return success, true, ""
	case reason := <-gone:
		return false, true, reason
	case <-ctx.Done():
		return false, false, ""
	}
}
