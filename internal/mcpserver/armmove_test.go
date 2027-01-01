package mcpserver

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/armmove"
	"mead/internal/brew"
	"mead/internal/envsync"
	"mead/internal/move"
	"mead/internal/setupcheck"
	"mead/internal/store"
)

func armPut(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func armReal(t *testing.T, ready bool) (*Real, string, string) {
	t.Helper()
	root := t.TempDir()
	intel, arm, home := filepath.Join(root, "usr-local"), filepath.Join(root, "opt-homebrew"), filepath.Join(root, "home")
	armPut(t, intel+"/bin/brew", "#!/bin/sh\nexit 9\n")
	for _, f := range []string{"wget", "terraform"} {
		armPut(t, intel+"/Cellar/"+f+"/1/INSTALL_RECEIPT.json", `{"installed_on_request":true}`)
	}
	armPut(t, intel+"/Cellar/dep/1/INSTALL_RECEIPT.json", `{"installed_on_request":false}`)
	armPut(t, intel+"/Caskroom/firefox/1/x", "x")
	armPut(t, home+"/.zprofile", `eval "$(`+intel+`/bin/brew shellenv)"`+"\n")
	r := &Real{UserData: func() store.UserData { return store.UserData{} }}
	r.ArmSource = func(s armmove.Source) armmove.Source {
		s.GOOS, s.Arch, s.Prefix, s.NativePrefix, s.Home, s.Shell = "darwin", "arm64", intel, arm, home, "/bin/zsh"
		s.Setup = func(context.Context) setupcheck.Report {
			if ready {
				return setupcheck.Report{Brew: arm + "/bin/brew", Prefix: arm, PathBrew: intel + "/bin/brew"}
			}
			return setupcheck.Report{Brew: intel + "/bin/brew", Prefix: intel, PathBrew: intel + "/bin/brew"}
		}
		s.Plan = func(_ context.Context, b *move.Bundle) (move.Plan, error) {
			return move.NewPlan(b, move.Env{Arch: "arm64", Installed: map[string]bool{"formula:wget": true}, Tapped: map[string]bool{}}), nil
		}
		s.Bottles = func(context.Context, []string) (map[string]string, error) {
			return map[string]string{"terraform": brew.BottleSource}, nil
		}
		return s
	}
	return r, intel, arm
}

func TestPlanArmMoveAnswersForAnAssistant(t *testing.T) {
	r, intel, arm := armReal(t, true)
	got, err := r.PlanArmMove(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !got.IntelHomebrew || !got.AppleSilicon || !got.AppleSiliconHomebrewReady || got.IntelPrefix != intel {
		t.Fatalf("answer = %+v", got)
	}
	if strings.Join(got.Formulae, ",") != "terraform,wget" || strings.Join(got.Casks, ",") != "firefox" || got.Dependencies != 1 {
		t.Errorf("lists = %+v", got)
	}
	if strings.Join(got.ToInstall, ",") != "terraform,firefox" || strings.Join(got.AlreadyHere, ",") != "wget" {
		t.Errorf("plan = %v / %v", got.ToInstall, got.AlreadyHere)
	}
	if strings.Join(got.BuildFromSource, ",") != "terraform" {
		t.Errorf("source = %v", got.BuildFromSource)
	}
	if got.MeadUses != arm+"/bin/brew" || got.TerminalRuns != intel+"/bin/brew" {
		t.Errorf("uses %s, terminal %s", got.MeadUses, got.TerminalRuns)
	}
	if len(got.ShellLinesToRemove) != 1 || !strings.Contains(got.ShellLinesToRemove[0], ".zprofile:1:") || !strings.Contains(got.ShellLineToAdd, arm+"/bin/brew shellenv") {
		t.Errorf("shell = %v, %q", got.ShellLinesToRemove, got.ShellLineToAdd)
	}
	var kinds []string
	for _, c := range got.CommandsForUser {
		kinds = append(kinds, c.Kind)
	}
	if strings.Join(kinds, ",") != "uninstallPreview,uninstall" || !strings.Contains(got.Next, "Move to Apple Silicon") {
		t.Errorf("commands %v, next %q", kinds, got.Next)
	}
}

func TestPlanArmMoveBeforeTheAppleSiliconHomebrewIsThere(t *testing.T) {
	r, _, _ := armReal(t, false)
	got, err := r.PlanArmMove(context.Background())
	if err != nil || got.AppleSiliconHomebrewReady || len(got.ToInstall) != 0 {
		t.Fatalf("answer = %+v, %v", got, err)
	}
	if len(got.CommandsForUser) == 0 || got.CommandsForUser[0].Kind != armmove.CmdInstallBrew || !strings.Contains(got.Next, "installs it") {
		t.Errorf("commands = %+v, next = %q", got.CommandsForUser, got.Next)
	}
}

func TestPlanArmMoveWhenThereIsNothingToMove(t *testing.T) {
	r, _, _ := armReal(t, true)
	prev := r.ArmSource
	r.ArmSource = func(s armmove.Source) armmove.Source {
		s = prev(s)
		s.Prefix = t.TempDir()
		return s
	}
	got, _ := r.PlanArmMove(context.Background())
	if got.IntelHomebrew || !got.AppleSilicon || !strings.Contains(got.Next, "nothing needs moving") || got.IntelPrefix != "" {
		t.Errorf("answer = %+v", got)
	}
	r.ArmSource = func(s armmove.Source) armmove.Source { s = prev(s); s.Arch = "x86_64"; return s }
	got, _ = r.PlanArmMove(context.Background())
	if got.AppleSilicon || !strings.Contains(got.Next, "not an Apple Silicon") {
		t.Errorf("intel answer = %+v", got)
	}
}

func TestArmMoveAnswerCutsLongLists(t *testing.T) {
	rep := &armmove.Report{Applicable: true, Detected: true, Ready: true}
	for i := 0; i < maxArmNames+20; i++ {
		rep.Taps = append(rep.Taps, "a/b")
	}
	a := armMoveAnswer(rep)
	if len(a.Taps) != maxArmNames || !a.Truncated {
		t.Errorf("taps %d, truncated %v", len(a.Taps), a.Truncated)
	}
}

func TestPlanArmMoveSkippedAndProblem(t *testing.T) {
	rep := &armmove.Report{Applicable: true, Detected: true, PlanError: "brew is busy"}
	if a := armMoveAnswer(rep); a.PlanProblem != "brew is busy" {
		t.Errorf("answer = %+v", a)
	}
	p := move.Plan{Skipped: []move.Skipped{{Item: move.Item{Name: "old"}, Reason: "disabled"}}, TapsToAdd: []string{"x/y"}}
	a := armMoveAnswer(&armmove.Report{Applicable: true, Detected: true, Ready: true, Plan: &p})
	if len(a.Skipped) != 1 || a.Skipped[0] != "old (disabled)" || len(a.TapsToAdd) != 1 {
		t.Errorf("answer = %+v", a)
	}
}

func TestScanProjectSaysWhichVersionsAManagerHasNoLinkFor(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "app")
	armPut(t, filepath.Join(dir, ".nvmrc"), "22\n")
	root := t.TempDir()
	armPut(t, filepath.Join(root, "brew/Cellar/node@22/22.11.0/bin/node"), "x")
	if err := os.MkdirAll(filepath.Join(root, "home/.nodenv"), 0o755); err != nil {
		t.Fatal(err)
	}
	r := &Real{ProjectSource: projectSource(), Previewer: emptyPreviewer(), EnvSync: func(in envsync.Inputs) envsync.Inputs {
		in.Home, in.Prefix = filepath.Join(root, "home"), filepath.Join(root, "brew")
		in.Getenv = func(string) string { return "" }
		return in
	}}
	got, err := r.ScanProject(context.Background(), dir)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(got.VersionManagers)
	if len(got.VersionManagers) != 3 || !got.VersionManagers[0].NeedsSync || !strings.Contains(string(raw), `"state":"notSynced"`) {
		t.Errorf("managers = %s", raw)
	}
}
