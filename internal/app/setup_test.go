package app

import (
	"context"
	"errors"
	"testing"

	"mead/internal/brew"
	"mead/internal/setupcheck"
	"mead/internal/store"
)

func TestSetupCheckGoesThroughTheAppsSettings(t *testing.T) {
	st := store.NewInMemory()
	if err := st.SetCaskAppDir("/Users/sam/Applications"); err != nil {
		t.Fatal(err)
	}
	var got setupcheck.Options
	a := &App{store: st, ctx: context.Background(), setupSource: func(s setupcheck.Source) setupcheck.Source {
		s.BrewPath = func() (string, error) { return "/opt/homebrew/bin/brew", nil }
		s.Installed = func(context.Context) ([]brew.BrewPackage, error) {
			return []brew.BrewPackage{{Name: "zoom", IsCask: true, Artifacts: []string{"Installer package: z.pkg"}}}, nil
		}
		s.Run = func(_ context.Context, o setupcheck.Options) setupcheck.Report {
			got = o
			return setupcheck.Report{Brew: o.BrewPath, Attention: 1}
		}
		return s
	}}
	r := a.SetupCheck()
	if r.Brew != "/opt/homebrew/bin/brew" || r.Attention != 1 {
		t.Errorf("report = %+v", r)
	}
	if got.CaskAppDir != "/Users/sam/Applications" || len(got.Casks) != 1 || !got.Casks[0].Pkg {
		t.Errorf("options = %+v", got)
	}
}

func TestSetupCheckWithoutHomebrew(t *testing.T) {
	a := &App{store: store.NewInMemory(), setupSource: func(s setupcheck.Source) setupcheck.Source {
		s.BrewPath = func() (string, error) { return "", errors.New("no brew") }
		// Everything else is real, on a throwaway shell.
		s.Run = func(_ context.Context, o setupcheck.Options) setupcheck.Report {
			return setupcheck.Run(setupcheck.Inputs{GOOS: "darwin", Arch: "arm64", Home: t.TempDir(), Groups: []string{"admin"}, BrewPath: o.BrewPath})
		}
		return s
	}}
	r := a.SetupCheck()
	if r.Brew != "" || r.Attention != 1 || r.Checks[0].ID != setupcheck.CheckBrew || r.Checks[0].Status != setupcheck.StatusProblem {
		t.Errorf("report = %+v", r)
	}
}

func TestSetupChecklistSeen(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	if a.SetupChecklistSeen() {
		t.Fatal("seen before it was shown")
	}
	if err := a.MarkSetupChecklistSeen(); err != nil {
		t.Fatal(err)
	}
	if !a.SetupChecklistSeen() {
		t.Error("not remembered")
	}
}
