package app

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/armmove"
	"mead/internal/brew"
	"mead/internal/envsync"
	"mead/internal/installpreview"
	"mead/internal/move"
	"mead/internal/setupcheck"
)

func armFile(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// armWorld is an Apple Silicon Mac with an Intel Homebrew in a temporary
// folder. mead uses the Apple Silicon one unless intelBrew is set.
type armWorld struct {
	intel, arm, home string
	intelBrew        bool
	plan             func(*move.Bundle) (move.Plan, error)
}

func newArmApp(t *testing.T) (*App, *jobEvents, string, *armWorld) {
	t.Helper()
	a, ev, marker := dryRunApp(t)
	root := t.TempDir()
	w := &armWorld{intel: filepath.Join(root, "usr-local"), arm: filepath.Join(root, "opt-homebrew"), home: filepath.Join(root, "home")}
	armFile(t, w.intel+"/bin/brew", "#!/bin/sh\ntouch '"+marker+"'\n")
	armFile(t, w.intel+"/Cellar/wget/1.0/INSTALL_RECEIPT.json", `{"installed_on_request":true}`)
	armFile(t, w.intel+"/Cellar/jq/1.7/INSTALL_RECEIPT.json", `{"installed_on_request":true}`)
	armFile(t, w.intel+"/Caskroom/firefox/140/x", "x")
	w.plan = func(b *move.Bundle) (move.Plan, error) {
		return move.NewPlan(b, move.Env{Arch: "arm64", Installed: map[string]bool{"formula:jq": true}, Tapped: map[string]bool{}}), nil
	}
	a.armSource = func(s armmove.Source) armmove.Source {
		s.GOOS, s.Arch, s.Prefix, s.NativePrefix, s.Home, s.Shell = "darwin", "arm64", w.intel, w.arm, w.home, "/bin/zsh"
		s.Plan = func(_ context.Context, b *move.Bundle) (move.Plan, error) { return w.plan(b) }
		s.Bottles = func(context.Context, []string) (map[string]string, error) {
			return map[string]string{"wget": brew.BottleYes}, nil
		}
		s.Setup = func(context.Context) setupcheck.Report {
			if w.intelBrew {
				return setupcheck.Report{Brew: w.intel + "/bin/brew", Prefix: w.intel}
			}
			return setupcheck.Report{Brew: w.arm + "/bin/brew", Prefix: w.arm, PathBrew: w.intel + "/bin/brew"}
		}
		return s
	}
	return a, ev, marker, w
}

func TestArmMoveReportsWhatTheIntelHomebrewHas(t *testing.T) {
	a, _, marker, w := newArmApp(t)
	r := a.ArmMove()
	if !r.Detected || !r.Ready || len(r.Formulae) != 2 || len(r.Casks) != 1 || r.Plan == nil {
		t.Fatalf("report = %+v", r)
	}
	if len(r.Plan.Install) != 2 || len(r.Plan.Present) != 1 {
		t.Errorf("plan = %+v", r.Plan)
	}
	if r.Prefix != w.intel {
		t.Errorf("prefix = %s", r.Prefix)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Error("the Intel brew was run")
	}
}

func TestArmMoveSize(t *testing.T) {
	a, _, _, w := newArmApp(t)
	armFile(t, w.intel+"/Cellar/big/1/f", strings.Repeat("a", 4096))
	got, err := a.ArmMoveSize()
	if err != nil || got.Bytes < 4096 || got.Human == "" {
		t.Errorf("size = %+v, %v", got, err)
	}
}

func TestStartArmMoveInstallsWhatWasCheckedAndNothingElse(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	t.Setenv("TMPDIR", t.TempDir())
	a, ev, marker, _ := newArmApp(t)
	a.StartArmMove()
	ev.wait(t, 1)
	out := ev.joined()
	if !strings.Contains(out, "dry run: would run brew bundle install --file=") {
		t.Fatalf("output = %q", out)
	}
	file := strings.Fields(strings.SplitN(out, "--file=", 2)[1])[0]
	got := read(t, file)
	if !strings.Contains(got, `brew "wget"`) || !strings.Contains(got, `cask "firefox"`) {
		t.Errorf("Brewfile = %q", got)
	}
	// What is installed already stays at its version.
	if !strings.HasSuffix(strings.TrimSpace(out), "--no-upgrade") {
		t.Errorf("output = %q", out)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Error("something really ran")
	}
}

func TestStartArmMoveRefusals(t *testing.T) {
	for name, tc := range map[string]struct {
		set  func(*armWorld)
		want string
	}{
		"mead uses the Intel brew": {func(w *armWorld) { w.intelBrew = true }, "isn't using the Homebrew"},
		"no Intel Homebrew":        {func(w *armWorld) { _ = os.RemoveAll(w.intel) }, "no Intel Homebrew"},
		"nothing to install": {func(w *armWorld) {
			w.plan = func(b *move.Bundle) (move.Plan, error) {
				return move.NewPlan(b, move.Env{Arch: "arm64", Installed: map[string]bool{"formula:jq": true, "formula:wget": true, "cask:firefox": true}, Tapped: map[string]bool{}}), nil
			}
		}, "nothing to install"},
		"planning fails": {func(w *armWorld) {
			w.plan = func(*move.Bundle) (move.Plan, error) { return move.Plan{}, os.ErrPermission }
		}, "couldn't work out"},
	} {
		t.Run(name, func(t *testing.T) {
			a, ev, marker, w := newArmApp(t)
			tc.set(w)
			a.StartArmMove()
			ev.wait(t, 1)
			if ev.done[0].Success || !strings.Contains(ev.done[0].Error, tc.want) {
				t.Errorf("done = %+v", ev.done)
			}
			if _, err := os.Stat(marker); err == nil {
				t.Error("something ran")
			}
		})
	}
}

func TestPreviewArmMoveUsesTheInstallPreview(t *testing.T) {
	a, _, _, _ := newArmApp(t)
	pv := &installpreview.Previewer{
		Brew: func(_ context.Context, args ...string) (string, error) {
			if args[0] == "trust" {
				return `{"taps":[],"formulae":[],"casks":[]}`, nil
			}
			return `{"formulae":[{"name":"wget","full_name":"wget","tap":"homebrew/core","versions":{"stable":"1.0"},"bottle":{"stable":{"files":{}}}}],"casks":[]}`, nil
		},
		Plan: func(context.Context, []string, []string) (brew.InstallPlan, error) {
			return brew.InstallPlan{Packages: []brew.PlannedInstall{{Name: "wget", Size: "1.5MB"}}}, nil
		},
	}
	a.previewer = pv
	got, err := a.PreviewArmMove()
	if err != nil || len(got.Items) == 0 {
		t.Fatalf("preview = %+v, %v", got, err)
	}
}

func TestPreviewArmMoveNeedsAPlan(t *testing.T) {
	a, _, _, w := newArmApp(t)
	w.intelBrew = true
	if _, err := a.PreviewArmMove(); err == nil {
		t.Error("previewed without a plan")
	}
}

// ---- version manager sync ----

func newSyncApp(t *testing.T) (*App, *jobEvents, string, string) {
	t.Helper()
	a, ev, marker := dryRunApp(t)
	root := t.TempDir()
	home, prefix := filepath.Join(root, "home"), filepath.Join(root, "brew")
	armFile(t, prefix+"/Cellar/node@22/22.11.0/bin/node", "x")
	armFile(t, prefix+"/Library/Homebrew/cmd/nodenv-sync.rb", "#")
	armFile(t, prefix+"/Library/Homebrew/cmd/pyenv-sync.rb", "#")
	if err := os.MkdirAll(home+"/.nodenv", 0o755); err != nil {
		t.Fatal(err)
	}
	a.envSync = func(in envsync.Inputs) envsync.Inputs {
		in.Home, in.Prefix = home, prefix
		in.Getenv = func(string) string { return "" }
		in.OnPath = func(p string) bool { return p == "pyenv" }
		return in
	}
	return a, ev, marker, home
}

func TestVersionManagersAreRead(t *testing.T) {
	a, _, _, _ := newSyncApp(t)
	ms := a.VersionManagers()
	if len(ms) != 3 || ms[0].ID != "nodenv" || !ms[0].Installed || !ms[0].NeedsSync || len(ms[0].Kegs) != 1 {
		t.Errorf("managers = %+v", ms)
	}
}

func TestSyncVersionManagerRunsTheBrewCommand(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, ev, marker, _ := newSyncApp(t)
	a.SyncVersionManager("nodenv")
	ev.wait(t, 1)
	if out := ev.joined(); !strings.Contains(out, "dry run: would run brew nodenv-sync") {
		t.Errorf("output = %q", out)
	}
	if !ev.done[0].Success {
		t.Errorf("done = %+v", ev.done)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Error("the sync really ran in a dry run")
	}
}

func TestSyncVersionManagerRefusals(t *testing.T) {
	for name, tc := range map[string]struct{ id, want string }{
		"unknown":         {"asdf", "unknown version manager"},
		"a brew command":  {"install", "unknown version manager"},
		"not installed":   {"rbenv", "isn't installed"},
		"no sync command": {"pyenv", ""},
	} {
		t.Run(name, func(t *testing.T) {
			t.Setenv("MEAD_DRY_RUN", "1")
			a, ev, _, _ := newSyncApp(t)
			if name == "no sync command" {
				a.envSync = func(in envsync.Inputs) envsync.Inputs {
					in.Prefix = t.TempDir()
					in.OnPath = func(string) bool { return true }
					in.Getenv = func(string) string { return "" }
					return in
				}
				tc.want = "no brew pyenv-sync command"
			}
			a.SyncVersionManager(tc.id)
			ev.wait(t, 1)
			if ev.done[0].Success || !strings.Contains(ev.done[0].Error, tc.want) {
				t.Errorf("done = %+v", ev.done)
			}
		})
	}
}
