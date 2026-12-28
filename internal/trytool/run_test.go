package trytool

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

type recorder struct {
	mu     sync.Mutex
	lines  []OutputEvent
	done   []DoneEvent
	signal chan struct{}
}

func newRecorder() *recorder { return &recorder{signal: make(chan struct{}, 16)} }

func (r *recorder) emit(name string, data ...any) {
	r.mu.Lock()
	switch e := data[0].(type) {
	case OutputEvent:
		r.lines = append(r.lines, e)
	case DoneEvent:
		r.done = append(r.done, e)
		r.signal <- struct{}{}
	}
	r.mu.Unlock()
}

func (r *recorder) text() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	var b strings.Builder
	for _, l := range r.lines {
		b.WriteString(l.Stream + ":" + l.Line + "\n")
	}
	return b.String()
}

func (r *recorder) wait(t *testing.T) DoneEvent {
	t.Helper()
	select {
	case <-r.signal:
	case <-time.After(15 * time.Second):
		t.Fatal("the try never finished")
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.done[len(r.done)-1]
}

// fakeBrew writes a brew that reports whether the formula is installed
// (installed is "" for not), and otherwise runs body for `brew exec`. It
// records every call in the returned log file.
func fakeBrew(t *testing.T, installed, body string) (path, calls string) {
	t.Helper()
	dir := t.TempDir()
	path = filepath.Join(dir, "brew")
	calls = filepath.Join(dir, "calls")
	script := `#!/bin/sh
echo "$@" >> '` + calls + `'
if [ "$1" = list ]; then
  echo '` + installed + `'
  [ -n '` + installed + `' ] && exit 0
  exit 1
fi
` + body + "\n"
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return path, calls
}

func testRunner(t *testing.T, brewPath string) (*Runner, *recorder) {
	t.Helper()
	rec := newRecorder()
	return &Runner{
		BrewPath: func() (string, error) { return brewPath, nil },
		Env:      func() []string { return os.Environ() },
		Emit:     rec.emit,
		Limits:   Limits{Timeout: 5 * time.Second, InstallTimeout: 10 * time.Second, MaxBytes: 1 << 20, MaxLine: 4096},
	}, rec
}

func plan(t *testing.T, args ...string) Plan {
	t.Helper()
	p, err := Build("jq", "jq", args, false)
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func TestRunStreamsOutputAndSucceeds(t *testing.T) {
	brewPath, calls := fakeBrew(t, "jq 1.7", `echo "out one"; echo "err one" >&2; echo "cwd=$PWD"; exit 0`)
	r, rec := testRunner(t, brewPath)
	if err := r.Start(context.Background(), "try-0001-aaaa", plan(t, "--version")); err != nil {
		t.Fatal(err)
	}
	done := rec.wait(t)
	if !done.Success || done.ExitCode != 0 || !done.WasInstalled || done.ID != "try-0001-aaaa" {
		t.Errorf("done = %+v", done)
	}
	text := rec.text()
	if !strings.Contains(text, "stdout:out one") || !strings.Contains(text, "stderr:err one") {
		t.Errorf("output = %q", text)
	}
	log, _ := os.ReadFile(calls)
	// The fake brew was called with the formula, a real temporary folder, no network and the command.
	if !strings.Contains(string(log), "exec --formulae=jq --sandbox=") || !strings.Contains(string(log), "--deny-network -- jq --version") {
		t.Errorf("brew was called with %q", log)
	}
	if strings.Contains(string(log), SandboxPlaceholder) {
		t.Errorf("the placeholder wasn't replaced: %q", log)
	}
	if r.Running() {
		t.Error("still running after done")
	}
}

func TestRunRemovesItsTemporaryFolder(t *testing.T) {
	brewPath, _ := fakeBrew(t, "jq 1.7", `echo "$PWD"; touch "$PWD/scratch"`)
	r, rec := testRunner(t, brewPath)
	if err := r.Start(context.Background(), "try-0002-aaaa", plan(t)); err != nil {
		t.Fatal(err)
	}
	rec.wait(t)
	dir := strings.TrimSpace(strings.TrimPrefix(strings.SplitN(rec.text(), "\n", 2)[0], "stdout:"))
	if !strings.Contains(dir, "mead-try-") {
		t.Fatalf("the command ran in %q", dir)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Errorf("temporary folder %s is still there", dir)
	}
}

func TestRunReportsAFailedCommand(t *testing.T) {
	brewPath, _ := fakeBrew(t, "jq 1.7", `echo "jq: command not found" >&2; exit 127`)
	r, rec := testRunner(t, brewPath)
	if err := r.Start(context.Background(), "try-0003-aaaa", plan(t)); err != nil {
		t.Fatal(err)
	}
	done := rec.wait(t)
	if done.Success || done.ExitCode != 127 || done.Error == "" {
		t.Errorf("done = %+v", done)
	}
}

func TestRunNeverGivesArgumentsToAShell(t *testing.T) {
	brewPath, calls := fakeBrew(t, "jq 1.7", `for a in "$@"; do echo "arg:$a"; done`)
	marker := filepath.Join(t.TempDir(), "ran")
	args := []string{"$(touch " + marker + ")", "; touch " + marker, "`touch " + marker + "`", "| touch " + marker, "*"}
	r, rec := testRunner(t, brewPath)
	if err := r.Start(context.Background(), "try-0004-aaaa", plan(t, args...)); err != nil {
		t.Fatal(err)
	}
	rec.wait(t)
	if _, err := os.Stat(marker); err == nil {
		t.Fatal("an argument was run by a shell")
	}
	text := rec.text()
	for _, a := range args {
		if !strings.Contains(text, "arg:"+a+"\n") {
			t.Errorf("argument %q didn't arrive as one argument:\n%s", a, text)
		}
	}
	_ = calls
}

func TestRunNotInstalledGetsTheLongTimeAndSaysSo(t *testing.T) {
	brewPath, _ := fakeBrew(t, "", `sleep 0.3; echo hi`)
	r, rec := testRunner(t, brewPath)
	r.Limits.Timeout = 50 * time.Millisecond // would stop it if it were used
	if err := r.Start(context.Background(), "try-0005-aaaa", plan(t)); err != nil {
		t.Fatal(err)
	}
	done := rec.wait(t)
	if !done.Success || done.WasInstalled {
		t.Errorf("done = %+v", done)
	}
}

func TestRunStopsAtTheTimeLimit(t *testing.T) {
	brewPath, _ := fakeBrew(t, "jq 1.7", `echo started; sleep 30`)
	r, rec := testRunner(t, brewPath)
	r.Limits.Timeout = 300 * time.Millisecond
	started := time.Now()
	if err := r.Start(context.Background(), "try-0006-aaaa", plan(t)); err != nil {
		t.Fatal(err)
	}
	done := rec.wait(t)
	if !done.TimedOut || done.Success || !strings.Contains(done.Error, "Stopped after") {
		t.Errorf("done = %+v", done)
	}
	if time.Since(started) > 10*time.Second {
		t.Error("took too long to stop")
	}
}

func TestRunStopsWhenOutputIsTooLarge(t *testing.T) {
	brewPath, _ := fakeBrew(t, "jq 1.7", `while true; do echo "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"; done`)
	r, rec := testRunner(t, brewPath)
	r.Limits.MaxBytes = 4096
	if err := r.Start(context.Background(), "try-0007-aaaa", plan(t)); err != nil {
		t.Fatal(err)
	}
	done := rec.wait(t)
	if !done.Truncated || done.Success {
		t.Errorf("done = %+v", done)
	}
	n := 0
	for _, l := range rec.lines {
		n += len(l.Line) + 1
	}
	if n > 4096+200 {
		t.Errorf("%d bytes of output got through", n)
	}
	if !strings.Contains(rec.text(), "Output stopped at") {
		t.Error("no note that the output was cut")
	}
}

func TestRunCutsLongLines(t *testing.T) {
	brewPath, _ := fakeBrew(t, "jq 1.7", `i=0; line=""; while [ $i -lt 2000 ]; do line="${line}abcdefghij"; i=$((i+1)); done; echo "$line"; echo next`)
	r, rec := testRunner(t, brewPath)
	r.Limits.MaxLine = 100
	if err := r.Start(context.Background(), "try-0008-aaaa", plan(t)); err != nil {
		t.Fatal(err)
	}
	rec.wait(t)
	for _, l := range rec.lines {
		if len(l.Line) > 100+len("…") {
			t.Errorf("a line of %d bytes got through", len(l.Line))
		}
	}
	if !strings.Contains(rec.text(), "stdout:next") {
		t.Error("the line after the long one was lost")
	}
}

func TestRunCleansEscapesAndControlCharacters(t *testing.T) {
	brewPath, _ := fakeBrew(t, "jq 1.7", `printf '\033[31mred\033[0m \007bell\r\n'`)
	r, rec := testRunner(t, brewPath)
	if err := r.Start(context.Background(), "try-0009-aaaa", plan(t)); err != nil {
		t.Fatal(err)
	}
	rec.wait(t)
	if !strings.Contains(rec.text(), "stdout:red bell\n") {
		t.Errorf("output = %q", rec.text())
	}
}

func TestCancelKillsTheWholeGroup(t *testing.T) {
	pidFile := filepath.Join(t.TempDir(), "pid")
	brewPath, _ := fakeBrew(t, "jq 1.7", `sleep 60 & echo $! > '`+pidFile+`'; echo started; wait`)
	r, rec := testRunner(t, brewPath)
	if err := r.Start(context.Background(), "try-0010-aaaa", plan(t)); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 100 && !strings.Contains(rec.text(), "started"); i++ {
		time.Sleep(50 * time.Millisecond)
	}
	if r.Cancel("some-other-id") {
		t.Error("cancelled a try that isn't running")
	}
	if !r.Cancel("try-0010-aaaa") {
		t.Fatal("Cancel found nothing to stop")
	}
	done := rec.wait(t)
	if !done.Stopped || done.Success {
		t.Errorf("done = %+v", done)
	}
	data, err := os.ReadFile(pidFile)
	if err != nil {
		t.Fatal(err)
	}
	pid := strings.TrimSpace(string(data))
	for i := 0; i < 100; i++ {
		if err := signal0(pid); err != nil {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Errorf("the command's own child %s is still running", pid)
}

func TestOnlyOneTryAtATime(t *testing.T) {
	brewPath, _ := fakeBrew(t, "jq 1.7", `sleep 30`)
	r, rec := testRunner(t, brewPath)
	if err := r.Start(context.Background(), "try-0011-aaaa", plan(t)); err != nil {
		t.Fatal(err)
	}
	if err := r.Start(context.Background(), "try-0011-bbbb", plan(t)); err == nil {
		t.Error("a second try started")
	}
	r.Shutdown()
	rec.wait(t)
	if r.Running() {
		t.Error("Shutdown left it running")
	}
	// Once done, another may start.
	if err := r.Start(context.Background(), "try-0011-cccc", plan(t)); err != nil {
		t.Errorf("couldn't start after the first ended: %v", err)
	}
	r.Shutdown()
	rec.wait(t)
}

func TestStartRefusesBadIdsAndMissingBrew(t *testing.T) {
	brewPath, calls := fakeBrew(t, "jq 1.7", `echo hi`)
	r, _ := testRunner(t, brewPath)
	for _, id := range []string{"", "short", "has space in it", "a/b/c/d/e/f/g/h"} {
		if err := r.Start(context.Background(), id, plan(t)); err == nil {
			t.Errorf("id %q was accepted", id)
		}
	}
	if _, err := os.Stat(calls); err == nil {
		t.Error("brew ran for a bad id")
	}
	r.BrewPath = func() (string, error) { return "", os.ErrNotExist }
	if err := r.Start(context.Background(), "try-0012-aaaa", plan(t)); err == nil {
		t.Error("started without brew")
	}
}

func TestDryRunLogsAndRunsNothing(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	brewPath, calls := fakeBrew(t, "jq 1.7", `echo hi`)
	r, rec := testRunner(t, brewPath)
	if err := r.Start(context.Background(), "try-0013-aaaa", plan(t, "--version")); err != nil {
		t.Fatal(err)
	}
	done := rec.wait(t)
	if !done.DryRun || !done.Success {
		t.Errorf("done = %+v", done)
	}
	if !strings.Contains(rec.text(), "dry run: would run brew exec --formulae=jq") {
		t.Errorf("output = %q", rec.text())
	}
	if _, err := os.Stat(calls); err == nil {
		t.Error("brew ran in a dry run, even to look")
	}
}

func TestShutdownWithNothingRunning(t *testing.T) {
	r, _ := testRunner(t, "/nonexistent")
	r.Shutdown()
	if r.Cancel("x") {
		t.Error("cancelled nothing")
	}
}

func TestNewRunnerUsesTheRealDefaults(t *testing.T) {
	r := NewRunner(func(string, ...any) {})
	if r.BrewPath == nil || r.Env == nil || r.Limits != DefaultLimits {
		t.Errorf("runner = %+v", r)
	}
	if DefaultLimits.Timeout > 2*time.Minute || DefaultLimits.MaxBytes > 1<<20 {
		t.Errorf("limits are too generous: %+v", DefaultLimits)
	}
}

// slowListBrew is a brew whose `list` takes a while, like a busy disk.
func slowListBrew(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "brew")
	script := "#!/bin/sh\nif [ \"$1\" = list ]; then sleep 2; echo 'jq 1.7'; exit 0; fi\necho ran\n"
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return path
}

func waitRunning(t *testing.T, r *Runner) {
	t.Helper()
	for i := 0; i < 200 && !r.Running(); i++ {
		time.Sleep(5 * time.Millisecond)
	}
	if !r.Running() {
		t.Fatal("the try never registered")
	}
}

func TestCancelDuringTheInstalledCheckStopsTheTry(t *testing.T) {
	r, rec := testRunner(t, slowListBrew(t))
	started := make(chan error, 1)
	go func() { started <- r.Start(context.Background(), "try-0020-aaaa", plan(t)) }()
	waitRunning(t, r)
	time.Sleep(50 * time.Millisecond)
	if !r.Cancel("try-0020-aaaa") {
		t.Fatal("Cancel found nothing to stop")
	}
	done := rec.wait(t)
	if !done.Stopped || done.Success {
		t.Errorf("done = %+v", done)
	}
	if err := <-started; err != nil {
		t.Errorf("Start = %v", err)
	}
	if strings.Contains(rec.text(), "ran") {
		t.Error("the command ran after it was cancelled")
	}
	if r.Running() {
		t.Error("still running")
	}
}

func TestShutdownDuringTheInstalledCheckStopsTheTry(t *testing.T) {
	r, rec := testRunner(t, slowListBrew(t))
	go func() { _ = r.Start(context.Background(), "try-0021-aaaa", plan(t)) }()
	waitRunning(t, r)
	time.Sleep(50 * time.Millisecond)
	r.Shutdown()
	done := rec.wait(t)
	if !done.Stopped {
		t.Errorf("done = %+v", done)
	}
	if r.Running() {
		t.Error("Shutdown left it running")
	}
}
