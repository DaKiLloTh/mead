package trytool

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"sync"
	"time"

	"mead/internal/brew"
	"mead/internal/dryrun"
)

// Events sent while a try runs, with OutputEvent and DoneEvent as the data.
const (
	EventOutput = "try:output"
	EventDone   = "try:done"
)

// OutputEvent is one line of what the command printed.
type OutputEvent struct {
	ID     string `json:"id"`
	Line   string `json:"line"`
	Stream string `json:"stream"`
}

// DoneEvent is sent once when a try ends.
type DoneEvent struct {
	ID       string `json:"id"`
	Success  bool   `json:"success"`
	ExitCode int    `json:"exitCode"`
	Error    string `json:"error,omitempty"`
	// WasInstalled says whether the formula was already on this Mac. When it
	// wasn't, brew exec installed it and it is still installed.
	WasInstalled bool `json:"wasInstalled"`
	TimedOut     bool `json:"timedOut,omitempty"`
	Truncated    bool `json:"truncated,omitempty"`
	Stopped      bool `json:"stopped,omitempty"`
	// DryRun means nothing ran.
	DryRun bool `json:"dryRun,omitempty"`
}

// Limits bound a try, so a command that hangs or floods can't go on.
type Limits struct {
	// Timeout is how long a command may run for a formula that is installed.
	Timeout time.Duration
	// InstallTimeout is the longer time when brew exec has to install first.
	InstallTimeout time.Duration
	// MaxBytes is how much output is kept before the command is stopped.
	MaxBytes int
	// MaxLine is the longest line shown. Longer ones are cut.
	MaxLine int
}

// DefaultLimits are what mead uses.
var DefaultLimits = Limits{Timeout: 60 * time.Second, InstallTimeout: 15 * time.Minute, MaxBytes: 256 << 10, MaxLine: 4096}

// Runner runs one try at a time.
type Runner struct {
	// BrewPath finds brew. Env is the environment it runs in.
	BrewPath func() (string, error)
	Env      func() []string
	// Emit sends an event to the screen.
	Emit   func(name string, data ...any)
	Limits Limits

	mu  sync.Mutex
	cur *running
}

type running struct {
	id     string
	cancel context.CancelFunc
	done   chan struct{}
	// stopped is set when the person closed the panel or mead quit.
	stopped bool
}

// NewRunner is a Runner for the real brew.
func NewRunner(emit func(name string, data ...any)) *Runner {
	return &Runner{BrewPath: brew.ResolveBrewPath, Env: brew.Env, Emit: emit, Limits: DefaultLimits}
}

var idPattern = regexp.MustCompile(`^[A-Za-z0-9-]{8,64}$`)

// Start runs plan's command and returns at once. Output and the end come as
// events with id, which the caller chooses so it can listen before it starts.
// Only one try runs at a time. A try that is still running is an error.
func (r *Runner) Start(ctx context.Context, id string, plan Plan) error {
	if !idPattern.MatchString(id) {
		return errors.New("invalid try id")
	}
	brewPath, err := r.BrewPath()
	if err != nil {
		return err
	}
	if dryrun.Enabled() {
		return r.dryRun(id, brewPath, plan)
	}
	r.mu.Lock()
	if r.cur != nil {
		r.mu.Unlock()
		return errors.New("a try is already running. Close it first")
	}
	// The cancel func exists before the lock is released, so Cancel and Shutdown
	// always find one, even while brew is still being asked if it is installed.
	baseCtx, cancel := context.WithCancel(ctx)
	run := &running{id: id, done: make(chan struct{}), cancel: cancel}
	r.cur = run
	r.mu.Unlock()

	fail := func(err error) error {
		cancel()
		r.mu.Lock()
		r.cur = nil
		r.mu.Unlock()
		return err
	}

	installed := r.isInstalled(baseCtx, brewPath, plan.Formula)
	// Stopped while checking: end it here, before anything runs.
	r.mu.Lock()
	stoppedEarly := run.stopped
	if stoppedEarly {
		r.cur = nil
	}
	r.mu.Unlock()
	if stoppedEarly {
		cancel()
		close(run.done)
		r.Emit(EventDone, DoneEvent{ID: id, Error: "Stopped.", Stopped: true, WasInstalled: installed})
		return nil
	}
	limit := r.Limits.Timeout
	if !installed {
		limit = r.Limits.InstallTimeout
	}
	dir, err := os.MkdirTemp("", "mead-try-")
	if err != nil {
		return fail(err)
	}
	runCtx, timeoutCancel := context.WithTimeout(baseCtx, limit)

	argv := make([]string, len(plan.Argv))
	for i, a := range plan.Argv {
		argv[i] = strings.ReplaceAll(a, SandboxPlaceholder, dir)
	}
	cmd := exec.Command(brewPath, argv...)
	cmd.Dir = dir
	cmd.Env = r.Env()
	cmd.Stdin = nil
	ownGroup(cmd)
	stdout, err1 := cmd.StdoutPipe()
	stderr, err2 := cmd.StderrPipe()
	if err1 != nil || err2 != nil {
		timeoutCancel()
		_ = os.RemoveAll(dir)
		return fail(errors.New("couldn't read the command's output"))
	}
	if err := cmd.Start(); err != nil {
		timeoutCancel()
		_ = os.RemoveAll(dir)
		return fail(err)
	}

	var (
		outMu     sync.Mutex
		total     int
		truncated bool
	)
	// emit sends a line, and stops the command once it has printed too much.
	emit := func(stream, line string) {
		outMu.Lock()
		defer outMu.Unlock()
		if truncated {
			return
		}
		if len(line) > r.Limits.MaxLine {
			line = line[:r.Limits.MaxLine] + "…"
		}
		total += len(line) + 1
		if total > r.Limits.MaxBytes {
			truncated = true
			r.Emit(EventOutput, OutputEvent{ID: id, Line: fmt.Sprintf("Output stopped at %d KB. The command was stopped.", r.Limits.MaxBytes>>10), Stream: "stderr"})
			cancel()
			return
		}
		r.Emit(EventOutput, OutputEvent{ID: id, Line: line, Stream: stream})
	}

	// Stop the whole group when the time is up or the person closes the panel.
	go func() {
		select {
		case <-runCtx.Done():
			signalGroup(cmd, false)
			select {
			case <-run.done:
			case <-time.After(2 * time.Second):
				signalGroup(cmd, true)
			}
		case <-run.done:
		}
	}()

	go func() {
		var pipes sync.WaitGroup
		pipes.Add(2)
		go pump(&pipes, stdout, "stdout", emit)
		go pump(&pipes, stderr, "stderr", emit)
		pipes.Wait()
		waitErr := cmd.Wait()
		timedOut := errors.Is(runCtx.Err(), context.DeadlineExceeded)
		close(run.done)
		cancel()
		timeoutCancel()
		_ = os.RemoveAll(dir)

		r.mu.Lock()
		stopped := run.stopped
		r.cur = nil
		r.mu.Unlock()

		outMu.Lock()
		wasTruncated := truncated
		outMu.Unlock()
		done := DoneEvent{ID: id, Success: waitErr == nil && !wasTruncated, WasInstalled: installed,
			TimedOut: timedOut, Truncated: wasTruncated, Stopped: stopped}
		if cmd.ProcessState != nil {
			done.ExitCode = cmd.ProcessState.ExitCode()
		}
		switch {
		case timedOut:
			done.Error = fmt.Sprintf("Stopped after %d seconds, the longest a try may run.", int(limit/time.Second))
		case stopped:
			done.Error = "Stopped."
		case wasTruncated:
			done.Error = "Stopped because it printed too much."
		case waitErr != nil:
			done.Error = waitErr.Error()
		}
		r.Emit(EventDone, done)
	}()
	return nil
}

// dryRun reports what would run, and runs nothing.
func (r *Runner) dryRun(id, brewPath string, plan Plan) error {
	args := make([]string, len(plan.Argv))
	copy(args, plan.Argv)
	msg := dryrun.Message(dryrun.Command(brewPath, args))
	log.Println(msg)
	r.Emit(EventOutput, OutputEvent{ID: id, Line: msg, Stream: "stdout"})
	r.Emit(EventDone, DoneEvent{ID: id, Success: true, DryRun: true, WasInstalled: true})
	return nil
}

// Cancel stops the try with id, such as when its panel closes. It reports
// whether one was running.
func (r *Runner) Cancel(id string) bool {
	r.mu.Lock()
	run := r.cur
	if run == nil || run.id != id {
		r.mu.Unlock()
		return false
	}
	run.stopped = true
	cancel := run.cancel
	r.mu.Unlock()
	cancel()
	return true
}

// Shutdown stops any try that is running, when mead quits, and waits for it.
func (r *Runner) Shutdown() {
	r.mu.Lock()
	run := r.cur
	if run != nil {
		run.stopped = true
	}
	r.mu.Unlock()
	if run == nil {
		return
	}
	run.cancel()
	select {
	case <-run.done:
	case <-time.After(5 * time.Second):
	}
}

// Running reports whether a try is running.
func (r *Runner) Running() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.cur != nil
}

// isInstalled asks brew whether the formula is on this Mac. It only reads.
func (r *Runner) isInstalled(ctx context.Context, brewPath, formula string) bool {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, brewPath, "list", "--formula", "--versions", formula)
	cmd.Env = r.Env()
	out, err := cmd.Output()
	return err == nil && strings.TrimSpace(string(out)) != ""
}

// pump reads a stream a line at a time, cutting nothing: emit cuts long lines.
func pump(wg *sync.WaitGroup, rd io.Reader, stream string, emit func(stream, line string)) {
	defer wg.Done()
	br := bufio.NewReaderSize(rd, 64<<10)
	for {
		line, isPrefix, err := br.ReadLine()
		if len(line) > 0 || err == nil {
			text := strings.TrimRight(string(line), "\r")
			// A line longer than the buffer comes in parts. Throw the rest away.
			for isPrefix && err == nil {
				_, isPrefix, err = br.ReadLine()
			}
			emit(stream, cleanLine(text))
		}
		if err != nil {
			return
		}
	}
}

var escapeRe = regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]`)

// cleanLine removes colour codes and control characters, which mean nothing
// in the panel.
func cleanLine(s string) string {
	s = escapeRe.ReplaceAllString(s, "")
	return strings.Map(func(r rune) rune {
		if r < 0x20 && r != '\t' || r == 0x7f {
			return -1
		}
		return r
	}, s)
}
