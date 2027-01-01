// Package jobs runs brew commands in the background and streams their
// output to the frontend over the Wails event bus.
package jobs

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/creack/pty"
	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/brew"
	"mead/internal/dryrun"
	"mead/internal/redact"
)

const (
	eventJobStart  = "job:start"
	eventJobOutput = "job:output"
	eventJobDone   = "job:done"
	eventJobQueue  = "job:queue"
	// eventJobProgress carries a running job's Progress (see progress.go).
	eventJobProgress = "job:progress"
)

// Manager launches and tracks background brew commands.
type Manager struct {
	ctx context.Context
	mu  sync.Mutex
	cmd map[string]*exec.Cmd
	// ptyIn holds the write side of a running interactive (pty-backed) job's
	// terminal, keyed by job id -- see StartMas/SendInput. Only jobs started
	// with a pty have an entry here; a plain Start/StartTracked job never
	// does, since SendInput on those wouldn't reach anything (no process is
	// reading from a terminal it doesn't have).
	ptyIn map[string]*os.File
	// running counts the jobs that have started and not finished.
	running atomic.Int32
	// log remembers recent jobs' output for AI assistants.
	log *Log

	// emit sends an event to the frontend. A field (defaulting to the Wails
	// event bus) so tests can record events without a real Wails runtime.
	emit func(name string, data ...any)
	// masPath locates the mas binary. A field (defaulting to
	// brew.ResolveMasPath) so tests can point it at a fake.
	masPath func() (string, error)
	// brewPath and osascriptPath locate brew and osascript for the
	// elevated-uninstall flow (see StartElevatedUninstall). Fields so tests
	// can point them at fake scripts instead of a real brew and a real
	// authorization dialog.
	brewPath      func() (string, error)
	osascriptPath func() (string, error)

	// lastOut holds, for each running job, when it last printed (see
	// watchWaiting). procs reads the process list. The timings are fields so
	// tests can use short ones.
	lastOut                 sync.Map
	procs                   func(context.Context) ([]procInfo, error)
	waitPoll                time.Duration
	quietBefore, stuckAfter time.Duration

	// The queue of jobs that change things (see queue.go).
	queue queueState
	// holds are the dry run jobs being held for dryrun.Hold, by job id. Closing
	// one cancels the job.
	holds map[string]chan struct{}
	// pre has the jobs that wait for the before-change hook (see withBefore).
	pre map[string]*hookState
	// progress is where each running job is, read from its output (see output).
	progress map[string]Progress
	// notRunWait and notRun are for OnNotRun.
	notRunWait map[string][]func(string)
	notRun     map[string]string
}

// NewManager creates an empty job Manager. Call setContext once the Wails
// runtime context is available (see the app package's Startup hook).
func NewManager() *Manager {
	jm := &Manager{
		cmd:           make(map[string]*exec.Cmd),
		ptyIn:         make(map[string]*os.File),
		holds:         make(map[string]chan struct{}),
		progress:      make(map[string]Progress),
		masPath:       brew.ResolveMasPath,
		brewPath:      brew.ResolveBrewPath,
		osascriptPath: resolveOsascript,
		log:           NewLog(),
		procs:         readProcs,
		waitPoll:      waitPoll,
		quietBefore:   quietBefore,
		stuckAfter:    stuckAfter,
	}
	jm.emit = func(name string, data ...any) {
		jm.count(name)
		jm.log.Record(name, data...)
		application.Get().Event.Emit(name, data...)
	}
	return jm
}

func (jm *Manager) count(event string) {
	switch event {
	case eventJobStart:
		jm.running.Add(1)
	case eventJobDone:
		jm.running.Add(-1)
	}
}

// Recent is the output of the last n jobs, newest first.
func (jm *Manager) Recent(n int) []LogEntry { return jm.log.Recent(n) }

// Log is the record of recent jobs, which tests can add to.
func (jm *Manager) Log() *Log { return jm.log }

// Running is how many jobs are running.
func (jm *Manager) Running() int { return int(jm.running.Load()) }

func (jm *Manager) SetContext(ctx context.Context) {
	jm.ctx = ctx
}

func newJobID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

// binaryTarget describes which local executable a job should run and what
// environment it should default to. Threading this through start() lets
// brew jobs and mas (Mac App Store CLI) jobs share the same launch/tracking
// machinery instead of start() hardcoding brew as it used to.
type binaryTarget struct {
	// resolve locates the binary's absolute path, or returns an error
	// explaining why it couldn't be found.
	resolve func() (string, error)
	// defaultEnv, if non-nil, supplies cmd.Env when the caller didn't pass
	// an explicit env. A nil defaultEnv leaves cmd.Env nil, i.e. the
	// subprocess simply inherits this process's environment.
	defaultEnv func() []string
	// lane names the queue a job with these arguments waits in, or is empty
	// for a job that only reads and runs at once (see queue.go).
	lane func(args []string) string
}

// brewTarget runs brew from wherever brewPath finds it, which a test can replace.
func (jm *Manager) brewTarget() binaryTarget {
	return binaryTarget{
		resolve:    func() (string, error) { return jm.brewPath() },
		defaultEnv: brew.Env,
		lane: func(args []string) string {
			if dryrun.BrewChanges(args) {
				return laneBrew
			}
			return ""
		},
	}
}

// Fail immediately reports a job that never started (e.g. failed input
// validation) so the frontend's job-tracking UI behaves consistently.
func (jm *Manager) Fail(title, errMsg string) string {
	id := newJobID()
	jm.emit(eventJobStart, StartEvent{ID: id, Title: title})
	jm.failDone(id, nil, errMsg)
	return id
}

// skipDryRun reports a job as done without running it when dry run is on and
// the command would change something. It is the one place every job started
// with start or StartMas passes through.
func (jm *Manager) skipDryRun(id, path string, args []string, onDone func(success bool)) bool {
	if !dryrun.Enabled() || !dryrun.Changes(path, args) {
		return false
	}
	if script, ok := dryrun.Script(); ok {
		jm.runScript(id, script, onDone)
		return true
	}
	jm.output(id, dryrun.Message(dryrun.Command(path, args)), "stdout")
	hold := dryrun.Hold()
	if hold <= 0 {
		jm.succeedDone(id, onDone)
		return true
	}
	// Keep the job running for a while, as a real one would, so a test can see
	// the jobs behind it wait.
	cancel := make(chan struct{})
	jm.mu.Lock()
	jm.holds[id] = cancel
	jm.mu.Unlock()
	go func() {
		select {
		case <-time.After(hold):
			jm.dropHold(id)
			jm.succeedDone(id, onDone)
		case <-cancel:
			jm.failDone(id, onDone, "signal: killed")
		}
	}()
	return true
}

func (jm *Manager) dropHold(id string) {
	jm.mu.Lock()
	delete(jm.holds, id)
	jm.mu.Unlock()
}

// failDone invokes onDone(false) if provided, then emits the job:done failure
// event for id. That order, the same for every finished job, means history is
// recorded before the frontend hears about it and reloads. It's the shared tail end of every path that reports a job as
// failed without it ever producing real subprocess output -- both Fail()
// above and every early-exit branch in start() below.
func (jm *Manager) failDone(id string, onDone func(success bool), errMsg string) {
	if onDone != nil {
		onDone(false)
	}
	jm.finish(DoneEvent{ID: id, Success: false, ExitCode: -1, Error: redact.Scrub(errMsg)})
}

// Start launches `brew <args...>` in the background, streaming its combined
// output to the frontend as job:output events, and returns the job id
// immediately so the caller (App method) can hand it back to JS.
func (jm *Manager) Start(title string, args ...string) string {
	return jm.start(jm.brewTarget(), title, false, false, nil, nil, args...)
}

// StartLenient behaves like Start, but a non-zero exit code is still
// reported as Success so the UI doesn't flag it as a failure (e.g. `brew
// doctor` exits 1 merely to signal it found something worth mentioning).
func (jm *Manager) StartLenient(title string, args ...string) string {
	return jm.start(jm.brewTarget(), title, true, false, nil, nil, args...)
}

// StartTracked behaves like Start, but additionally invokes onDone with the
// final success flag once the job finishes — used to record history entries
// without threading that concern through every call site.
func (jm *Manager) StartTracked(title string, onDone func(success bool), args ...string) string {
	return jm.start(jm.brewTarget(), title, false, false, nil, onDone, args...)
}

// StartWithEnv behaves like Start, but replaces the default brew.Env() with
// env -- used only by the explicit "Update Homebrew" action, which is the
// one place we actually want brew's auto-update behavior to run.
func (jm *Manager) StartWithEnv(title string, env []string, args ...string) string {
	return jm.start(jm.brewTarget(), title, false, false, env, nil, args...)
}

// StartTrackedWithEnv is StartTracked with env in place of brew.Env().
func (jm *Manager) StartTrackedWithEnv(title string, env []string, onDone func(success bool), args ...string) string {
	return jm.start(jm.brewTarget(), title, false, false, env, onDone, args...)
}

// StartQuietWithEnv behaves like StartWithEnv, but marks the job "quiet" in
// its job:start event (see StartEvent.Quiet), telling the frontend not to
// auto-open the job console or pop a completion toast for it -- used by the
// periodic background `brew update` (see App.UpdateQuiet), which should
// stay unobtrusive rather than interrupting the user's session every time it
// fires. It still runs through the normal job machinery, so it's visible in
// job history if the user opens the console themselves.
func (jm *Manager) StartQuietWithEnv(title string, env []string, args ...string) string {
	return jm.start(jm.brewTarget(), title, false, true, env, nil, args...)
}

// StartMas behaves like Start, but launches the `mas` CLI (Mac App Store
// bridge) instead of brew, with a pseudo-terminal as its *controlling
// terminal* -- used for App Store app upgrades, which brew itself has no
// knowledge of.
//
// Why: for apps delivered as an installer package (Xcode), mas downloads
// unprivileged and then runs `sudo /usr/sbin/installer ...` and a second
// `sudo /bin/sh -c ...` itself (mas-cli/mas, AppStoreAction.swift install()),
// with no -A/-S flag. sudo reads its password from /dev/tty, so with no
// controlling terminal it fails outright ("a terminal is required to read
// the password"). Earlier attempts that didn't work: wrapping the whole mas
// process in `osascript ... with administrator privileges` (mas then runs as
// root with no SUDO_UID for its own dropRoot(), "Failed to get sudo uid"),
// and setting SUDO_ASKPASS (Apple's sudo ignored it).
//
// The pty is attached to stdin only (Setctty on fd 0). stdout and stderr stay
// plain pipes on purpose: mas draws a `#####---- 12%` progress bar with
// cursor-clearing escape codes whenever its stdout is a terminal, which would
// flood the job console. sudo's prompt still reaches us because it's written
// to /dev/tty, i.e. the pty. That means a password can be typed back (see
// SendInput), and if sudo is configured for Touch ID (pam_tid, see
// internal/system/touchid.go) the fingerprint sheet appears with no typing.
func (jm *Manager) StartMas(title string, args ...string) string {
	id := newJobID()
	lane := ""
	if dryrun.MasChanges(args) {
		lane = laneMas
	}
	run := func() { jm.launchMas(id, args) }
	if jm.submit(lane, id, StartEvent{ID: id, Title: title, Interactive: true}, ChangeInfo{}, run) {
		run()
	}
	return id
}

// launchMas runs the mas job id, once the queue lets it.
func (jm *Manager) launchMas(id string, args []string) {
	masPath, err := jm.masPath()
	if err != nil {
		jm.failDone(id, nil, err.Error())
		return
	}

	if jm.skipDryRun(id, masPath, args, nil) {
		return
	}

	ptmx, tty, err := pty.Open()
	if err != nil {
		jm.failDone(id, nil, err.Error())
		return
	}

	cmd := exec.Command(masPath, args...)
	cmd.Stdin = tty
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true, Setctty: true, Ctty: 0}
	stdout, err1 := cmd.StdoutPipe()
	stderr, err2 := cmd.StderrPipe()
	if err1 != nil || err2 != nil {
		_ = ptmx.Close()
		_ = tty.Close()
		jm.failDone(id, nil, "failed to create output pipes")
		return
	}

	if err := cmd.Start(); err != nil {
		_ = ptmx.Close()
		_ = tty.Close()
		jm.failDone(id, nil, err.Error())
		return
	}
	// The child has its own copy of the slave side now; keeping ours open
	// would stop the master from ever seeing EOF when the child exits.
	_ = tty.Close()

	jm.mu.Lock()
	jm.ptyIn[id] = ptmx
	jm.mu.Unlock()
	jm.track(id, cmd)

	var pipes sync.WaitGroup
	pipes.Add(2)
	stopWatch := jm.watchWaiting(id, cmd.Process.Pid)
	go jm.pipe(&pipes, id, "stdout", stdout)
	go jm.pipe(&pipes, id, "stderr", stderr)

	var ptyDone sync.WaitGroup
	ptyDone.Add(1)
	go jm.pipePTY(&ptyDone, id, ptmx)

	go func() {
		pipes.Wait()
		err := cmd.Wait()
		stopWatch()
		// Closing the master unblocks pipePTY's Read once the child is gone.
		_ = ptmx.Close()
		ptyDone.Wait()

		jm.mu.Lock()
		delete(jm.cmd, id)
		delete(jm.ptyIn, id)
		jm.mu.Unlock()

		done := DoneEvent{ID: id, Success: err == nil, ExitCode: cmd.ProcessState.ExitCode()}
		if err != nil {
			done.Error = err.Error()
		}
		jm.finish(done)
	}()

}

// pipePTY streams a pty-backed job's combined output the same way pipe does
// for a plain job, but reads and emits whatever's available on every Read
// rather than waiting for a newline. This matters specifically for a
// password prompt like sudo's "Password:", which is written with no
// trailing newline at all -- a newline-scanning reader (like pipe/scanLines
// below) would sit there waiting for a delimiter that never arrives until
// after the user has already typed something, so the prompt itself would
// never reach the frontend for the user to see and respond to.
func (jm *Manager) pipePTY(wg *sync.WaitGroup, id string, r io.Reader) {
	defer wg.Done()
	buf := make([]byte, 4096)
	for {
		n, err := r.Read(buf)
		if n > 0 {
			jm.touch(id)
			for _, line := range splitPTYChunk(buf[:n]) {
				jm.output(id, line, "stdout")
			}
		}
		if err != nil {
			return
		}
	}
}

// ansiEscapeRe matches CSI escape sequences (colors, cursor movement,
// clear-line) that a program writing to a terminal may emit; they mean
// nothing in the job console's plain-text lines.
var ansiEscapeRe = regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]`)

// splitPTYChunk splits one raw Read() of pty output into the individual
// lines it contains. Unlike scanLines above (used for plain pipe-based
// jobs), a trailing fragment with no newline is still returned as a line of
// its own rather than withheld -- necessary for a prompt like sudo's
// "Password:", which is written with no trailing newline at all. A
// newline-only reader would sit waiting for a delimiter that never arrives
// until after the user has already typed something, so the prompt itself
// would never reach the frontend for them to see and respond to.
func splitPTYChunk(chunk []byte) []string {
	text := strings.TrimRight(ansiEscapeRe.ReplaceAllString(string(chunk), ""), "\r\n")
	if text == "" {
		return nil
	}
	var lines []string
	for line := range strings.SplitSeq(text, "\n") {
		line = strings.Trim(line, "\r")
		if line != "" {
			lines = append(lines, line)
		}
	}
	return lines
}

// SendInput writes text (plus a trailing newline, as if the user pressed
// Return) to a running interactive (pty-backed) job's terminal -- the only
// way to answer a prompt like sudo's, since that job has no other stdin.
// Returns false if id doesn't name a currently-running interactive job.
func (jm *Manager) SendInput(id string, text string) bool {
	jm.mu.Lock()
	w, ok := jm.ptyIn[id]
	jm.mu.Unlock()
	if !ok {
		return false
	}
	_, err := w.Write([]byte(text + "\n"))
	return err == nil
}

// resolveOsascript finds the osascript binary the elevated-uninstall flow
// hands its authorization script to.
func resolveOsascript() (string, error) {
	p, err := exec.LookPath("osascript")
	if err != nil {
		return "", errors.New("could not find the `osascript` executable on this system")
	}
	return p, nil
}

// commandLine is the command a brew job runs, for a bug report.
func commandLine(args []string) string { return redact.Scrub("brew " + strings.Join(args, " ")) }

func (jm *Manager) start(target binaryTarget, title string, lenient bool, quiet bool, env []string, onDone func(success bool), args ...string) string {
	return jm.startNoted(target, title, nil, lenient, quiet, env, onDone, args...)
}

// StartTrackedNoted is StartTracked with a note: just before the job runs, it
// is asked for lines to print first, such as a warning that an app is still
// open. Asking when the job runs, not when it was queued, means the lines
// describe how things are then.
func (jm *Manager) StartTrackedNoted(title string, note func() []string, onDone func(success bool), args ...string) string {
	return jm.startNoted(jm.brewTarget(), title, note, false, false, nil, onDone, args...)
}

// printNote prints the lines of a job's note.
func (jm *Manager) printNote(id string, note func() []string) {
	if note == nil {
		return
	}
	for _, line := range note() {
		jm.emit(eventJobOutput, OutputEvent{ID: id, Line: line, Stream: "stdout"})
	}
}

func (jm *Manager) startNoted(target binaryTarget, title string, note func() []string, lenient bool, quiet bool, env []string, onDone func(success bool), args ...string) string {
	id := newJobID()
	lane := ""
	if target.lane != nil {
		lane = target.lane(args)
	}
	run := func() {
		jm.printNote(id, note)
		jm.launch(target, id, lenient, env, onDone, args)
	}
	if jm.submit(lane, id, StartEvent{ID: id, Title: title, Quiet: quiet, Command: commandLine(args)}, ChangeInfo{Cmds: [][]string{args}}, run) {
		run()
	}
	return id
}

// launch runs the job id, once the queue lets it.
func (jm *Manager) launch(target binaryTarget, id string, lenient bool, env []string, onDone func(success bool), args []string) {
	path, err := target.resolve()
	if err != nil {
		jm.failDone(id, onDone, err.Error())
		return
	}
	if jm.skipDryRun(id, path, args, onDone) {
		return
	}

	cmd := exec.Command(path, args...)
	if env != nil {
		cmd.Env = env
	} else if target.defaultEnv != nil {
		cmd.Env = target.defaultEnv()
	}
	cmd.Stdin = nil
	// Its own process group, so Cancel stops what brew started too.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}

	stdout, err1 := cmd.StdoutPipe()
	stderr, err2 := cmd.StderrPipe()

	if err1 != nil || err2 != nil {
		jm.failDone(id, onDone, "failed to create output pipes")
		return
	}

	if err := cmd.Start(); err != nil {
		jm.failDone(id, onDone, err.Error())
		return
	}

	jm.track(id, cmd)

	stopWatch := jm.watchWaiting(id, cmd.Process.Pid)
	var wg sync.WaitGroup
	wg.Add(2)
	go jm.pipe(&wg, id, "stdout", stdout)
	go jm.pipe(&wg, id, "stderr", stderr)

	go func() {
		wg.Wait()
		err := cmd.Wait()
		stopWatch()

		jm.mu.Lock()
		delete(jm.cmd, id)
		jm.mu.Unlock()

		done := DoneEvent{ID: id, Success: err == nil || lenient, ExitCode: cmd.ProcessState.ExitCode()}
		if err != nil && !lenient {
			done.Error = err.Error()
		}
		if onDone != nil {
			onDone(done.Success)
		}
		jm.finish(done)
	}()

}

// scanLines splits on '\n' or '\r' so carriage-return-driven progress
// meters (brew's download progress, curl-style) render as successive
// lines instead of one huge buffered line.
func scanLines(data []byte, atEOF bool) (advance int, token []byte, err error) {
	if atEOF && len(data) == 0 {
		return 0, nil, nil
	}
	for i, b := range data {
		if b == '\n' || b == '\r' {
			return i + 1, data[:i], nil
		}
	}
	if atEOF {
		return len(data), data, nil
	}
	return 0, nil, nil
}

func (jm *Manager) pipe(wg *sync.WaitGroup, id, stream string, r io.Reader) {
	jm.pipeCapturing(wg, id, stream, r, nil)
}

// pipeCapturing is pipe, plus appending every line to capture when it is not
// nil, for a job phase whose output the caller needs to inspect afterwards
// (see runPhase). The lines are still streamed to the frontend as usual.
func (jm *Manager) pipeCapturing(wg *sync.WaitGroup, id, stream string, r io.Reader, capture *lineCapture) {
	defer wg.Done()
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	scanner.Split(scanLines)
	for scanner.Scan() {
		line := scanner.Text()
		if line == "" {
			continue
		}
		jm.touch(id)
		if capture != nil {
			capture.add(line)
		}
		jm.output(id, line, stream)
	}
}

// output sends one line of a job's output to the frontend and, if it tells
// where the job is, a progress event after it.
func (jm *Manager) output(id, line, stream string) {
	line = redact.Scrub(line)
	jm.emit(eventJobOutput, OutputEvent{ID: id, Line: line, Stream: stream})
	jm.mu.Lock()
	p, ok := jm.progress[id]
	if !ok {
		p = NewProgress()
	}
	next, changed := p.Next(line)
	if changed {
		jm.progress[id] = next
	}
	jm.mu.Unlock()
	if changed {
		jm.emit(eventJobProgress, ProgressEvent{ID: id, Progress: next})
	}
}

// Cancel terminates a running job, or takes a job that is still waiting out of
// the queue.
func (jm *Manager) Cancel(id string) bool {
	if jm.cancelQueued(id) {
		return true
	}
	jm.mu.Lock()
	defer jm.mu.Unlock()
	if hold, ok := jm.holds[id]; ok {
		delete(jm.holds, id)
		close(hold)
		return true
	}
	cmd, ok := jm.cmd[id]
	if !ok || cmd.Process == nil {
		// Waiting for the before-change hook, or just about to start: the job
		// is stopped before brew runs, or the moment it does.
		if st := jm.pre[id]; st != nil && !st.cancelled {
			st.cancelled = true
			st.cancel()
			return true
		}
		return false
	}
	killGroup(cmd)
	return true
}

// NewManagerWithTools is a Manager that finds brew and mas with the given
// functions and reports events to emit instead of the Wails event bus. Tests
// of the app use it to put fake tools behind the real job code.
func NewManagerWithTools(brewPath, masPath func() (string, error), emit func(name string, data ...any)) *Manager {
	jm := NewManager()
	jm.brewPath, jm.masPath, jm.emit = brewPath, masPath, emit
	return jm
}

// runScript plays a dry run script (see dryrun.Script) as the job's output,
// spread over the hold time, and ends the job with the script's exit code.
// Cancel stops it early.
func (jm *Manager) runScript(id string, s dryrun.Scripted, onDone func(success bool)) {
	cancel := make(chan struct{})
	jm.mu.Lock()
	jm.holds[id] = cancel
	jm.mu.Unlock()
	var gap time.Duration
	if len(s.Lines) > 0 {
		gap = s.Hold / time.Duration(len(s.Lines))
	}
	go func() {
		for _, line := range s.Lines {
			if gap > 0 {
				select {
				case <-time.After(gap):
				case <-cancel:
					jm.failDone(id, onDone, "signal: killed")
					return
				}
			}
			jm.output(id, line, "stdout")
		}
		jm.dropHold(id)
		if s.ExitCode == 0 {
			jm.succeedDone(id, onDone)
			return
		}
		if onDone != nil {
			onDone(false)
		}
		jm.finish(DoneEvent{ID: id, ExitCode: s.ExitCode, Error: "exit status " + strconv.Itoa(s.ExitCode)})
	}()
}
