package armmove

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/intelbrew"
	"mead/internal/move"
	"mead/internal/setupcheck"
)

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// world is an Apple Silicon Mac with an Intel Homebrew in a temporary "usr/local".
type world struct {
	t     *testing.T
	root  string
	intel string
	arm   string
	home  string
	src   Source
	asked []string
}

func newWorld(t *testing.T) *world {
	t.Helper()
	root := t.TempDir()
	w := &world{t: t, root: root, intel: filepath.Join(root, "usr-local"), arm: filepath.Join(root, "opt-homebrew"), home: filepath.Join(root, "home")}
	write(t, w.intel+"/bin/brew", "#!/bin/sh\necho INTEL BREW MUST NEVER RUN >&2\nexit 9\n")
	for _, f := range []string{"wget", "jq", "terraform"} {
		write(t, w.intel+"/Cellar/"+f+"/1.0/INSTALL_RECEIPT.json", `{"installed_on_request":true,"source":{"tap":"homebrew/core"}}`)
	}
	write(t, w.intel+"/Cellar/libidn2/2.3/INSTALL_RECEIPT.json", `{"installed_on_request":false}`)
	write(t, w.intel+"/Caskroom/firefox/140/x", "x")
	write(t, w.intel+"/Library/Taps/hashicorp/homebrew-tap/x", "x")
	write(t, w.home+"/.zprofile", "eval \"$("+w.intel+"/bin/brew shellenv)\"\n")
	w.src = Source{
		GOOS: "darwin", Arch: "arm64", Prefix: w.intel, NativePrefix: w.arm, Home: w.home, Shell: "/bin/zsh", Version: "3.4.0",
		Setup: func(context.Context) setupcheck.Report {
			return setupcheck.Report{Brew: w.arm + "/bin/brew", Prefix: w.arm, PathBrew: w.intel + "/bin/brew"}
		},
		Plan: func(_ context.Context, b *move.Bundle) (move.Plan, error) {
			w.asked = append(w.asked, b.Brewfile)
			return move.NewPlan(b, move.Env{Arch: "arm64", Installed: map[string]bool{"formula:jq": true}, Tapped: map[string]bool{}}), nil
		},
		Bottles: func(_ context.Context, names []string) (map[string]string, error) {
			return map[string]string{"wget": brew.BottleYes, "terraform": brew.BottleSource}, nil
		},
	}
	return w
}

func TestNotAnAppleSiliconMac(t *testing.T) {
	w := newWorld(t)
	w.src.Arch = "x86_64"
	if r := Load(context.Background(), w.src); r.Applicable || r.Detected {
		t.Errorf("report = %+v", r)
	}
	w = newWorld(t)
	w.src.GOOS = "linux"
	if r := Load(context.Background(), w.src); r.Applicable {
		t.Errorf("linux report = %+v", r)
	}
}

func TestNoIntelHomebrew(t *testing.T) {
	w := newWorld(t)
	w.src.Prefix = t.TempDir()
	r := Load(context.Background(), w.src)
	if !r.Applicable || r.Detected || len(r.Commands) != 0 || r.Plan != nil || r.Formulae == nil {
		t.Errorf("report = %+v", r)
	}
}

func TestDetectsAndListsWithoutRunningTheIntelBrew(t *testing.T) {
	w := newWorld(t)
	r := Load(context.Background(), w.src)
	if !r.Applicable || !r.Detected || r.Prefix != w.intel {
		t.Fatalf("report = %+v", r)
	}
	if len(r.Formulae) != 4 || r.Dependencies != 1 || len(r.Casks) != 1 || len(r.Taps) != 1 {
		t.Errorf("formulae %d, dependencies %d, casks %d, taps %d", len(r.Formulae), r.Dependencies, len(r.Casks), len(r.Taps))
	}
	if strings.Contains(r.Brewfile, "libidn2") || !strings.Contains(r.Brewfile, `brew "wget"`) {
		t.Errorf("Brewfile = %s", r.Brewfile)
	}
	if !r.Ready || r.UsingIntel || !r.TerminalIntel {
		t.Errorf("ready %v, usingIntel %v, terminalIntel %v", r.Ready, r.UsingIntel, r.TerminalIntel)
	}
}

func TestPlanAndBottles(t *testing.T) {
	w := newWorld(t)
	r := Load(context.Background(), w.src)
	if r.Plan == nil || len(w.asked) != 1 {
		t.Fatalf("plan = %+v, asked %v", r.Plan, w.asked)
	}
	if len(r.Plan.Install) != 3 || len(r.Plan.Present) != 1 || r.Plan.Present[0].Name != "jq" || len(r.Plan.TapsToAdd) != 1 {
		t.Errorf("plan = %+v", r.Plan)
	}
	// Only formulae from Homebrew's own tap are asked about, and the answer is sorted.
	if len(r.Bottles) != 2 || r.Bottles[0].Name != "terraform" || r.Bottles[1].State != brew.BottleYes || r.BuildFromSource != 1 {
		t.Errorf("bottles = %+v, source = %d", r.Bottles, r.BuildFromSource)
	}
}

func TestMeadUsingTheIntelBrewGetsNoPlanAndTheInstaller(t *testing.T) {
	w := newWorld(t)
	w.src.Setup = func(context.Context) setupcheck.Report {
		return setupcheck.Report{Brew: w.intel + "/bin/brew", Prefix: w.intel, PathBrew: w.intel + "/bin/brew"}
	}
	r := Load(context.Background(), w.src)
	if r.Ready || !r.UsingIntel || r.Plan != nil || len(w.asked) != 0 {
		t.Fatalf("report = %+v", r)
	}
	if r.Commands[0].Kind != CmdInstallBrew || !strings.Contains(r.Commands[0].Text, "install.sh") {
		t.Errorf("commands = %+v", r.Commands)
	}
}

func TestNoHomebrewAtAllNeedsTheInstaller(t *testing.T) {
	w := newWorld(t)
	w.src.Setup = func(context.Context) setupcheck.Report { return setupcheck.Report{} }
	r := Load(context.Background(), w.src)
	if r.Ready || r.UsingIntel || r.TerminalIntel || r.Commands[0].Kind != CmdInstallBrew {
		t.Errorf("report = %+v", r)
	}
}

func TestUninstallCommandsAreCopyOnlyAndNameThePrefix(t *testing.T) {
	w := newWorld(t)
	r := Load(context.Background(), w.src)
	var preview, real string
	for _, c := range r.Commands {
		switch c.Kind {
		case CmdUninstallPreview:
			preview = c.Text
		case CmdUninstall:
			real = c.Text
		case CmdInstallBrew:
			t.Error("the installer is offered when the Apple Silicon Homebrew is there")
		}
	}
	if !strings.Contains(real, "uninstall.sh") || !strings.HasSuffix(real, "--path="+w.intel) || strings.Contains(real, "--dry-run") {
		t.Errorf("uninstall = %s", real)
	}
	if preview != real+" --dry-run" {
		t.Errorf("preview = %s", preview)
	}
	if strings.Contains(real, "sudo") {
		t.Errorf("uninstall runs sudo itself: %s", real)
	}
}

func TestUninstallQuotesAPrefixWithSpaces(t *testing.T) {
	if got := uninstallScript("/Users/me/My Brew"); !strings.HasSuffix(got, "--path='/Users/me/My Brew'") {
		t.Errorf("script = %s", got)
	}
	if got := uninstallScript("/it's"); !strings.HasSuffix(got, `--path='/it'\''s'`) {
		t.Errorf("script = %s", got)
	}
}

func TestThePrefixCanBePointedElsewhere(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(PrefixEnv, dir)
	s := Source{}
	s.fill()
	if s.Prefix != dir {
		t.Errorf("prefix = %s", s.Prefix)
	}
	t.Setenv(PrefixEnv, "relative/path")
	s = Source{}
	s.fill()
	if s.Prefix != "/usr/local" {
		t.Errorf("a relative path was taken: %s", s.Prefix)
	}
	t.Setenv(PrefixEnv, "")
	s = Source{}
	s.fill()
	if s.Prefix != "/usr/local" {
		t.Errorf("prefix = %s", s.Prefix)
	}
}

func TestShellLines(t *testing.T) {
	w := newWorld(t)
	r := Load(context.Background(), w.src)
	if len(r.ShellRemove) != 1 || !strings.Contains(r.ShellRemove[0].Text, w.intel+"/bin/brew") || r.ShellRemove[0].Number != 1 {
		t.Errorf("remove = %+v", r.ShellRemove)
	}
	if r.ShellAdd.Line != `eval "$(`+w.arm+`/bin/brew shellenv)"` || r.ShellAdd.File != "~/.zprofile" || r.ShellAdd.Present {
		t.Errorf("add = %+v", r.ShellAdd)
	}
	write(t, w.home+"/.zshrc", `eval "$(`+w.arm+`/bin/brew shellenv)"`+"\n")
	if r := Load(context.Background(), w.src); !r.ShellAdd.Present {
		t.Errorf("add = %+v", r.ShellAdd)
	}
}

func TestPlanFailureIsReported(t *testing.T) {
	w := newWorld(t)
	w.src.Plan = func(context.Context, *move.Bundle) (move.Plan, error) { return move.Plan{}, errors.New("brew is busy") }
	r := Load(context.Background(), w.src)
	if r.Plan != nil || r.PlanError != "brew is busy" || len(r.Bottles) != 0 {
		t.Errorf("report = %+v", r)
	}
}

func TestBottleFailureLeavesThePlan(t *testing.T) {
	w := newWorld(t)
	w.src.Bottles = func(context.Context, []string) (map[string]string, error) { return nil, errors.New("offline") }
	r := Load(context.Background(), w.src)
	if r.Plan == nil || len(r.Bottles) != 0 || r.BuildFromSource != 0 {
		t.Errorf("report = %+v", r)
	}
}

func TestEmptyIntelHomebrewHasNothingToInstall(t *testing.T) {
	w := newWorld(t)
	w.src.Prefix = t.TempDir()
	write(t, w.src.Prefix+"/bin/brew", "#!/bin/sh\n")
	called := false
	w.src.Bottles = func(context.Context, []string) (map[string]string, error) { called = true; return nil, nil }
	r := Load(context.Background(), w.src)
	if !r.Detected || r.Plan == nil || len(r.Plan.Install) != 0 || called {
		t.Errorf("report = %+v, bottles asked %v", r, called)
	}
}

func TestDefaultsReadThisMac(t *testing.T) {
	s := Source{}
	s.fill()
	if s.Prefix != "/usr/local" || s.NativePrefix != "/opt/homebrew" || s.GOOS != "darwin" || s.Setup == nil || s.Plan == nil || s.Bottles == nil || s.Mine == nil {
		t.Errorf("source = %+v", s)
	}
}

func TestBundleIsAnIntelOne(t *testing.T) {
	w := newWorld(t)
	b := Bundle(intelbrew.Read(w.intel), "1.2.3")
	if b.Manifest.Arch != "x86_64" || b.Manifest.AppVersion != "1.2.3" || b.Manifest.HasData {
		t.Errorf("manifest = %+v", b.Manifest)
	}
}
