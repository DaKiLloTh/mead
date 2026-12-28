package app

import (
	"context"
	"errors"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/jobs"
	"mead/internal/platform"
	"mead/internal/redact"
	"mead/internal/setupcheck"
)

// Made-up secrets, never real ones.
var (
	diagClassic = "ghp_" + strings.Repeat("Qa1Wb2Ec", 5)
	diagFine    = "github_pat_11ZZZZZZ0" + strings.Repeat("aB_3", 15)
)

// diagApp is an App on a made-up Mac, with a fake brew that records what it was asked.
func diagApp(t *testing.T) (*App, *[][]string) {
	t.Helper()
	var asked [][]string
	a := &App{ctx: t.Context(), jobs: jobs.NewManager()}
	a.diag.redactor = func() redact.Redactor {
		return redact.Redactor{Home: "/Users/bilbo", User: "bilbo", Host: "Bilbos-Mac-mini.local"}
	}
	a.diag.version = func() string { return "3.5.0" }
	a.diag.chip = func() string { return "Apple M1" }
	a.diag.rosetta = func() bool { return false }
	a.diag.mac = func() platform.Mac { return platform.Mac{Arch: "arm64", Major: 15, Version: "15.2"} }
	a.diag.setup = func(context.Context) setupcheck.Report {
		return setupcheck.Report{Prefix: "/opt/homebrew", Brew: "/opt/homebrew/bin/brew", PathBrew: "/opt/homebrew/bin/brew", Shell: "/bin/zsh"}
	}
	a.diag.brewOut = func(_ context.Context, args ...string) (string, error) {
		asked = append(asked, args)
		switch args[0] {
		case "--version":
			return "Homebrew 5.0.3\n", nil
		case "config":
			return "HOMEBREW_VERSION: 5.0.3\nHOMEBREW_CACHE: /Users/bilbo/Library/Caches/Homebrew\nHOMEBREW_GITHUB_API_TOKEN=" + diagClassic + "\nHost: Bilbos-Mac-mini.local\n", nil
		}
		return "", errors.New("unexpected " + args[0])
	}
	return a, &asked
}

func TestDiagnosticsOnlyRunsReadOnlyBrewCommands(t *testing.T) {
	a, asked := diagApp(t)
	rep, err := a.Diagnostics("")
	if err != nil {
		t.Fatal(err)
	}
	if len(*asked) != 2 || (*asked)[0][0] != "--version" || (*asked)[1][0] != "config" {
		t.Errorf("brew was asked %v, want --version and config", *asked)
	}
	if rep.IssueURL != "https://github.com/Homebrew/brew/issues/new/choose" {
		t.Errorf("issue url = %q", rep.IssueURL)
	}
	for _, want := range []string{"mead: 3.5.0", "macOS: 15.2 (arm64)", "Chip: Apple M1", "Homebrew 5.0.3", "HOMEBREW_VERSION: 5.0.3", "~/Library/Caches/Homebrew", "Not run in this session", "Homebrew prefix: /opt/homebrew"} {
		if !strings.Contains(rep.Text, want) {
			t.Errorf("missing %q in:\n%s", want, rep.Text)
		}
	}
	for _, bad := range []string{"bilbo", "Bilbo", diagClassic, "ghp_"} {
		if strings.Contains(rep.Text, bad) {
			t.Errorf("%q survived:\n%s", bad, rep.Text)
		}
	}
}

func TestDiagnosticsUsesTheDoctorRunFromThisSession(t *testing.T) {
	a, _ := diagApp(t)
	a.rememberDoctor([]brew.DoctorWarning{{Text: "Warning: Homebrew's bin is not in /Users/bilbo/.zshrc"}}, nil)
	rep, _ := a.Diagnostics("")
	if !strings.Contains(rep.Text, "1 warning(s)") || !strings.Contains(rep.Text, "~/.zshrc") || strings.Contains(rep.Text, "bilbo") {
		t.Errorf("got:\n%s", rep.Text)
	}
	a.rememberDoctor(nil, errors.New("brew doctor timed out"))
	rep, _ = a.Diagnostics("")
	if !strings.Contains(rep.Text, "couldn't finish: brew doctor timed out") {
		t.Errorf("got:\n%s", rep.Text)
	}
}

func TestDiagnosticsOfAFailedJob(t *testing.T) {
	a, _ := diagApp(t)
	log := a.jobs.Log()
	log.Record("job:start", jobs.StartEvent{ID: "j1", Title: "Upgrade jq", Command: "brew upgrade jq"})
	for i := 0; i < 250; i++ {
		log.Record("job:output", jobs.OutputEvent{ID: "j1", Line: "log line"})
	}
	log.Record("job:output", jobs.OutputEvent{ID: "j1", Line: "Error: /Users/bilbo/x failed with " + diagFine})
	log.Record("job:done", jobs.DoneEvent{ID: "j1", Success: false, ExitCode: 1, Error: "exit status 1"})
	rep, err := a.Diagnostics("j1")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"Command: brew upgrade jq", "Status: failed, exit code 1", "Error: ~/x failed with"} {
		if !strings.Contains(rep.Text, want) {
			t.Errorf("missing %q in:\n%s", want, rep.Text)
		}
	}
	if strings.Contains(rep.Text, diagFine) || strings.Contains(rep.Text, "bilbo") {
		t.Errorf("a secret or a name survived:\n%s", rep.Text)
	}
	if got := strings.Count(rep.Text, "log line"); got != 200-1 {
		t.Errorf("%d output lines kept, want the last 200 (199 plus the error line)", got)
	}
}

func TestDiagnosticsOfAJobThatIsGone(t *testing.T) {
	a, _ := diagApp(t)
	if _, err := a.Diagnostics("nope"); err == nil || !strings.Contains(err.Error(), "no longer has") {
		t.Errorf("error = %v", err)
	}
}

func TestDiagnosticsWhenBrewIsMissing(t *testing.T) {
	a, _ := diagApp(t)
	a.diag.brewOut = func(context.Context, ...string) (string, error) {
		return "", errors.New("could not find the `brew` executable on this system")
	}
	rep, err := a.Diagnostics("")
	if err != nil || !strings.Contains(rep.Text, "Couldn't be read: could not find the `brew` executable") {
		t.Errorf("%v\n%s", err, rep.Text)
	}
}

func TestDiagnosticsAlsoRemovesTheSavedToken(t *testing.T) {
	a, _ := diagApp(t)
	redact.SetSecret("odd-saved-token-with-no-prefix")
	t.Cleanup(func() { redact.SetSecret("") })
	a.diag.brewOut = func(context.Context, ...string) (string, error) { return "curl: odd-saved-token-with-no-prefix", nil }
	rep, _ := a.Diagnostics("")
	if strings.Contains(rep.Text, "odd-saved-token") {
		t.Errorf("got:\n%s", rep.Text)
	}
}

func TestTheDefaultRedactorKnowsThisUser(t *testing.T) {
	a := &App{}
	r := a.redactor()
	if r.Home == "" || r.User == "" {
		t.Errorf("redactor = %+v", r)
	}
	if strings.Contains(r.Text("x "+r.Home+"/y"), r.Home) {
		t.Error("the home folder survived")
	}
}
