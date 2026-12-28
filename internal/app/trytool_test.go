package app

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"mead/internal/trytool"
)

type tryEvents struct {
	mu    sync.Mutex
	lines []string
	done  []trytool.DoneEvent
}

func (e *tryEvents) emit(_ string, data ...any) {
	e.mu.Lock()
	defer e.mu.Unlock()
	switch v := data[0].(type) {
	case trytool.OutputEvent:
		e.lines = append(e.lines, v.Line)
	case trytool.DoneEvent:
		e.done = append(e.done, v)
	}
}

func (e *tryEvents) wait(t *testing.T) trytool.DoneEvent {
	t.Helper()
	for i := 0; i < 300; i++ {
		e.mu.Lock()
		if len(e.done) > 0 {
			d := e.done[len(e.done)-1]
			e.mu.Unlock()
			return d
		}
		e.mu.Unlock()
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatal("the try never finished")
	return trytool.DoneEvent{}
}

// tryApp is an App whose tries run a fake brew that prints its arguments.
func tryApp(t *testing.T, body string) (*App, *tryEvents, string) {
	t.Helper()
	dir := t.TempDir()
	calls := filepath.Join(dir, "calls")
	script := "#!/bin/sh\necho \"$@\" >> '" + calls + "'\n" +
		"if [ \"$1\" = list ]; then echo 'jq 1.7'; exit 0; fi\n" + body + "\n"
	path := filepath.Join(dir, "brew")
	if err := os.WriteFile(path, []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	ev := &tryEvents{}
	a := &App{}
	a.try = &trytool.Runner{
		BrewPath: func() (string, error) { return path, nil },
		Env:      os.Environ,
		Emit:     ev.emit,
		Limits:   trytool.DefaultLimits,
	}
	return a, ev, calls
}

func TestTryPlanShowsTheExactCommand(t *testing.T) {
	a := &App{}
	p, err := a.TryPlan("ripgrep", "rg", `--version "two words"`, false)
	if err != nil {
		t.Fatal(err)
	}
	if p.Display != "brew exec --formulae=ripgrep '--sandbox=<temporary folder>' --deny-network -- rg --version 'two words'" {
		t.Errorf("display = %s", p.Display)
	}
	if len(p.Args) != 2 || p.Args[1] != "two words" {
		t.Errorf("args = %q", p.Args)
	}
	// An empty command means one named like the formula.
	if p, err = a.TryPlan("node@20", "", "", true); err != nil || p.Command != "node" || p.DenyNetwork {
		t.Errorf("plan = %+v, %v", p, err)
	}
}

func TestTryPlanRefusesWhatIsntSafe(t *testing.T) {
	a := &App{}
	for _, c := range [][3]string{
		{"--evil", "x", ""}, {"jq", "./sh", ""}, {"jq", "jq", `"unclosed`}, {"jq", "jq", "a\nb"},
	} {
		if _, err := a.TryPlan(c[0], c[1], c[2], false); err == nil {
			t.Errorf("TryPlan(%q) should fail", c)
		}
	}
}

func TestTryRunStreamsThroughTheApp(t *testing.T) {
	a, ev, calls := tryApp(t, `echo "hello from jq"`)
	if err := a.TryRun("try-app-0001", "jq", "jq", "--version", false); err != nil {
		t.Fatal(err)
	}
	done := ev.wait(t)
	if !done.Success || done.ID != "try-app-0001" {
		t.Errorf("done = %+v", done)
	}
	if !strings.Contains(strings.Join(ev.lines, "\n"), "hello from jq") {
		t.Errorf("lines = %q", ev.lines)
	}
	log, _ := os.ReadFile(calls)
	if !strings.Contains(string(log), "--deny-network -- jq --version") {
		t.Errorf("brew calls = %q", log)
	}
}

func TestTryRunRefusesBadInputBeforeRunningBrew(t *testing.T) {
	a, _, calls := tryApp(t, `echo hi`)
	if err := a.TryRun("try-app-0002", "jq", "/bin/sh", "", false); err == nil {
		t.Error("a path was accepted as the command")
	}
	if err := a.TryRun("try-app-0003", "jq", "jq", `"open`, false); err == nil {
		t.Error("an unclosed quote was accepted")
	}
	if _, err := os.Stat(calls); err == nil {
		t.Error("brew was called for refused input")
	}
}

func TestTryCancelStopsARunningTry(t *testing.T) {
	a, ev, _ := tryApp(t, `sleep 30`)
	if err := a.TryRun("try-app-0004", "jq", "jq", "", false); err != nil {
		t.Fatal(err)
	}
	if !a.TryCancel("try-app-0004") {
		t.Fatal("nothing to cancel")
	}
	if done := ev.wait(t); !done.Stopped {
		t.Errorf("done = %+v", done)
	}
	if a.TryCancel("try-app-0004") {
		t.Error("cancelled twice")
	}
}

func TestTryRunInDryRunNeverCallsBrew(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, ev, calls := tryApp(t, `echo ran`)
	if err := a.TryRun("try-app-0005", "jq", "jq", "--help", false); err != nil {
		t.Fatal(err)
	}
	done := ev.wait(t)
	if !done.DryRun {
		t.Errorf("done = %+v", done)
	}
	if !strings.Contains(strings.Join(ev.lines, "\n"), "dry run: would run brew exec") {
		t.Errorf("lines = %q", ev.lines)
	}
	if _, err := os.Stat(calls); err == nil {
		t.Error("brew was called in a dry run")
	}
}

func TestServiceShutdownStopsATry(t *testing.T) {
	a, ev, _ := tryApp(t, `sleep 30`)
	if err := a.TryRun("try-app-0006", "jq", "jq", "", false); err != nil {
		t.Fatal(err)
	}
	if err := a.ServiceShutdown(); err != nil {
		t.Fatal(err)
	}
	if done := ev.wait(t); !done.Stopped {
		t.Errorf("done = %+v", done)
	}
}

func TestTryRunnerIsMadeOnce(t *testing.T) {
	a := &App{}
	if a.tryRunner() == nil || a.tryRunner() != a.tryRunner() {
		t.Error("the runner isn't made once")
	}
}

func TestTryCommandsOffersTheFormulasPrograms(t *testing.T) {
	prefix := t.TempDir()
	if err := os.MkdirAll(filepath.Join(prefix, "bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(prefix, "bin", "rg"), []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	a, _, _ := tryApp(t, "if [ \"$1\" = --prefix ]; then echo '"+prefix+"'; exit 0; fi")
	c, err := a.TryCommands("ripgrep")
	if err != nil || c.Default != "rg" || c.Guessed || len(c.Commands) != 1 {
		t.Errorf("TryCommands = %+v, %v", c, err)
	}
	// With nothing named, the plan uses the same default.
	if p, err := a.TryPlan("ripgrep", "", "", false); err != nil || p.Command != "rg" {
		t.Errorf("plan = %+v, %v", p, err)
	}
	if _, err := a.TryCommands("--evil"); err == nil {
		t.Error("a bad name was accepted")
	}
}
