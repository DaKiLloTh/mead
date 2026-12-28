package app

import (
	"context"
	"os"
	"os/exec"
	"os/user"
	"strings"
	"sync"
	"time"

	"mead/internal/brew"
	"mead/internal/diagnostics"
	"mead/internal/mcpserver"
	"mead/internal/platform"
	"mead/internal/redact"
	"mead/internal/setupcheck"
)

// DiagnosticsReport is the text for a Homebrew bug report, and where to file one.
type DiagnosticsReport struct {
	// Text is exactly what Copy puts on the clipboard.
	Text string `json:"text"`
	// IssueURL is Homebrew's issue form. mead only opens it in the browser.
	IssueURL string `json:"issueUrl"`
}

// diagState is what the bug report is made from besides the commands it runs.
type diagState struct {
	mu     sync.Mutex
	doctor *diagnostics.Doctor

	// The next fields replace the Mac in tests.
	redactor func() redact.Redactor
	brewOut  func(ctx context.Context, args ...string) (string, error)
	chip     func() string
	version  func() string
	mac      func() platform.Mac
	rosetta  func() bool
	setup    func(ctx context.Context) setupcheck.Report
}

// rememberDoctor keeps the result of the last brew doctor, in memory only, so
// a bug report can include it without running it again.
func (a *App) rememberDoctor(warnings []brew.DoctorWarning, err error) {
	d := &diagnostics.Doctor{At: time.Now().Format(time.RFC3339)}
	if err != nil {
		d.Err = err.Error()
	}
	for _, w := range warnings {
		d.Warnings = append(d.Warnings, w.Text)
	}
	a.diag.mu.Lock()
	a.diag.doctor = d
	a.diag.mu.Unlock()
}

// Diagnostics writes the text Homebrew's bug report form asks for: brew
// config, brew doctor if it ran, mead's setup checks and, for a failed job, its
// command and last lines of output. It is made on this Mac with read-only
// commands, and the user's name, home folder, Mac's name, email addresses and
// tokens are taken out. Nothing is sent: the window shows the text and the user
// copies it. jobID is a failed job's id, or "" for none.
func (a *App) Diagnostics(jobID string) (DiagnosticsReport, error) {
	ctx := a.armContext()
	in := diagnostics.Input{MeadVersion: a.meadVersion()}
	mac := platform.CurrentMac
	if a.diag.mac != nil {
		mac = a.diag.mac
	}
	m := mac()
	in.MacOS, in.Arch = m.Version, m.Arch
	in.Chip = a.chipName()
	in.Rosetta = platform.UnderRosetta()
	if a.diag.rosetta != nil {
		in.Rosetta = a.diag.rosetta()
	}

	run := brew.RunBrew
	if a.diag.brewOut != nil {
		run = a.diag.brewOut
	}
	// Both only read. A slow brew config can't hold the window up for long.
	cmdCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	if out, err := run(cmdCtx, "--version"); err != nil {
		in.BrewVersionErr = err.Error()
	} else {
		in.BrewVersion = out
	}
	if out, err := run(cmdCtx, "config"); err != nil {
		in.BrewConfigErr = err.Error()
	} else {
		in.BrewConfig = out
	}

	a.diag.mu.Lock()
	in.Doctor = a.diag.doctor
	a.diag.mu.Unlock()

	setup := a.loadSetup
	if a.diag.setup != nil {
		setup = a.diag.setup
	}
	report := setup(ctx)
	in.Setup = &report

	if jobID != "" {
		e, ok := a.jobs.Log().Find(jobID)
		if !ok {
			return DiagnosticsReport{}, errJobGone
		}
		in.Job = &diagnostics.Job{Title: e.Title, Command: e.Command, Status: e.Status, ExitCode: e.ExitCode, Error: e.Error, Output: e.Output, Trimmed: e.Trimmed}
	}
	return DiagnosticsReport{Text: diagnostics.Build(in, a.redactor()), IssueURL: diagnostics.IssueURL}, nil
}

type diagError string

func (e diagError) Error() string { return string(e) }

const errJobGone = diagError("mead no longer has that job's output. Run it again, then copy the diagnostics")

func (a *App) meadVersion() string {
	if a.diag.version != nil {
		return a.diag.version()
	}
	return mcpserver.AppVersion()
}

// redactor knows who this Mac's user is, so the text can leave them out.
func (a *App) redactor() redact.Redactor {
	if a.diag.redactor != nil {
		return a.diag.redactor()
	}
	r := redact.Redactor{}
	r.Home, _ = os.UserHomeDir()
	if u, err := user.Current(); err == nil {
		r.User = u.Username
		if u.Name != "" && u.Name != u.Username {
			r.Extra = append(r.Extra, u.Name)
		}
	}
	if r.User == "" {
		r.User = os.Getenv("USER")
	}
	r.Host, _ = os.Hostname()
	return r
}

// chipName is the processor's name, such as "Apple M2 Pro".
func (a *App) chipName() string {
	if a.diag.chip != nil {
		return a.diag.chip()
	}
	out, err := exec.Command("/usr/sbin/sysctl", "-n", "machdep.cpu.brand_string").Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}
