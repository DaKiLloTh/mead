package app

import (
	"context"
	"os"
	"slices"
	"strings"
	"testing"

	"mead/internal/mcpserver"
)

// ranArgs is each brew command the fake brew was run with.
func ranArgs(t *testing.T, marker string) []string {
	t.Helper()
	raw, err := os.ReadFile(marker)
	if err != nil {
		return nil
	}
	return strings.Split(strings.TrimSpace(string(raw)), "\n")
}

func TestInstallWithOptionsRunsBrewWithThoseFlags(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "")
	cases := []struct {
		name    string
		do      func(a *App) string
		want    string
		wantJob string
	}{
		{"source", func(a *App) string { return a.InstallWith("wget", false, []string{"build-from-source", "verbose"}) },
			"brew install --build-from-source --verbose wget", "Install wget (--build-from-source --verbose)"},
		{"head", func(a *App) string { return a.InstallWith("jq", false, []string{"head"}) },
			"brew install --HEAD jq", "Install jq (--HEAD)"},
		{"cask", func(a *App) string { return a.InstallWith("firefox", true, []string{"adopt"}) },
			"brew install --cask --adopt firefox", "Install firefox (--adopt)"},
		{"cask with appdir", func(a *App) string {
			_ = a.store.SetCaskAppDir("/Users/me/Apps")
			return a.InstallWith("firefox", true, []string{"skip-cask-deps"})
		}, "brew install --cask --appdir=/Users/me/Apps --skip-cask-deps firefox", "Install firefox (--skip-cask-deps)"},
		{"reinstall", func(a *App) string { return a.ReinstallWith("wget", false, []string{"build-from-source"}) },
			"brew reinstall --build-from-source wget", "Reinstall wget (--build-from-source)"},
		{"none is the plain command", func(a *App) string { return a.InstallWith("wget", false, nil) },
			"brew install wget", "Install wget"},
		{"Install keeps working", func(a *App) string { return a.Install("wget", false) },
			"brew install wget", "Install wget"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			a, ev, marker := dryRunApp(t)
			c.do(a)
			ev.wait(t, 1)
			if got := ranArgs(t, marker); !slices.Equal(got, []string{c.want}) {
				t.Errorf("ran %q, want %q", got, c.want)
			}
			if !slices.Equal(ev.titles, []string{c.wantJob}) {
				t.Errorf("job titles = %q, want %q", ev.titles, c.wantJob)
			}
		})
	}
}

func TestInstallWithRefusedOptionsRunsNothing(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "")
	for name, tc := range map[string]struct {
		cask bool
		opts []string
		want string
	}{
		"unknown":           {false, []string{"--cc=/tmp/evil"}, "unknown option"},
		"debug hangs":       {false, []string{"debug"}, "unknown option"},
		"source for a cask": {true, []string{"build-from-source"}, "doesn't apply"},
		"conflict":          {false, []string{"build-from-source", "force-bottle"}, "can't be used together"},
		"force and adopt":   {true, []string{"force", "adopt"}, "can't be used together"},
	} {
		t.Run(name, func(t *testing.T) {
			a, ev, marker := dryRunApp(t)
			a.InstallWith("wget", tc.cask, tc.opts)
			ev.wait(t, 1)
			if got := ranArgs(t, marker); len(got) != 0 {
				t.Errorf("brew ran: %v", got)
			}
			if d := ev.done[0]; d.Success || !strings.Contains(d.Error, tc.want) {
				t.Errorf("done = %+v, want a failure saying %q", d, tc.want)
			}
			if saved := a.SavedInstallOptions("install", "wget", tc.cask); len(saved) != 0 {
				t.Errorf("refused options were remembered: %v", saved)
			}
		})
	}
	a, ev, marker := dryRunApp(t)
	a.InstallWith("bad name; rm -rf /", false, []string{"verbose"})
	ev.wait(t, 1)
	if ev.done[0].Success {
		t.Error("a bad name ran")
	}
	if got := ranArgs(t, marker); len(got) != 0 {
		t.Errorf("brew ran: %v", got)
	}
}

func TestDryRunLogsTheOptions(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, ev, marker := dryRunApp(t)
	a.InstallWith("wget", false, []string{"build-from-source", "keep-tmp"})
	a.ReinstallWith("firefox", true, []string{"adopt"})
	ev.wait(t, 2)
	if got := ranArgs(t, marker); len(got) != 0 {
		t.Fatalf("something ran in dry run: %v", got)
	}
	out := ev.joined()
	for _, want := range []string{
		"dry run: would run brew install --build-from-source --keep-tmp wget",
		"dry run: would run brew reinstall --cask --adopt firefox",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("output lacks %q:\n%s", want, out)
		}
	}
}

func TestInstallCommandLineIsWhatRuns(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "")
	a, ev, marker := dryRunApp(t)
	_ = a.store.SetCaskAppDir("/Users/me/My Apps")
	line, err := a.InstallCommandLine("install", "firefox", true, []string{"force", "verbose"})
	if err != nil || line != "brew install --cask '--appdir=/Users/me/My Apps' --force --verbose firefox" {
		t.Fatalf("line = %q, %v", line, err)
	}
	line, _ = a.InstallCommandLine("install", "wget", false, nil)
	if line != "brew install wget" {
		t.Errorf("plain = %q", line)
	}
	a.InstallWith("wget", false, []string{"only-dependencies"})
	line, _ = a.InstallCommandLine("install", "wget", false, []string{"only-dependencies"})
	ev.wait(t, 1)
	if got := ranArgs(t, marker); len(got) != 1 || got[0] != line {
		t.Errorf("ran %v, shown %q", got, line)
	}
	for _, bad := range []struct {
		command, name string
		opts          []string
	}{{"install", "x y", nil}, {"install", "wget", []string{"nope"}}, {"upgrade", "wget", []string{"verbose"}}} {
		if _, err := a.InstallCommandLine(bad.command, bad.name, false, bad.opts); err == nil {
			t.Errorf("%v gave a command line", bad)
		}
	}
}

func TestInstallOptionsAreRememberedPerPackage(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, ev, _ := dryRunApp(t)
	if got := a.SavedInstallOptions("install", "wget", false); got == nil || len(got) != 0 {
		t.Fatalf("nothing yet should be an empty list, got %#v", got)
	}
	a.InstallWith("wget", false, []string{"verbose", "build-from-source"})
	ev.wait(t, 1)
	if got := a.SavedInstallOptions("install", "wget", false); !slices.Equal(got, []string{"build-from-source", "verbose"}) {
		t.Errorf("saved = %v", got)
	}
	// Another package, another command and the cask of the same name are separate.
	if len(a.SavedInstallOptions("install", "jq", false))+len(a.SavedInstallOptions("reinstall", "wget", false))+len(a.SavedInstallOptions("install", "wget", true)) != 0 {
		t.Error("options leaked to something else")
	}
	// Installing with none forgets them.
	a.InstallWith("wget", false, nil)
	ev.wait(t, 2)
	if got := a.SavedInstallOptions("install", "wget", false); len(got) != 0 {
		t.Errorf("none should forget, got %v", got)
	}
	// Reset.
	a.InstallWith("wget", false, []string{"keep-tmp"})
	ev.wait(t, 3)
	if err := a.ForgetInstallOptions("install", "wget", false); err != nil {
		t.Fatal(err)
	}
	if got := a.SavedInstallOptions("install", "wget", false); len(got) != 0 {
		t.Errorf("reset left %v", got)
	}
}

func TestSavedOptionsThatNoLongerApplyAreDropped(t *testing.T) {
	a, _, _ := dryRunApp(t)
	_ = a.store.SetInstallOptions("install:formula:wget", []string{"verbose", "removed-flag", "adopt", "keep-tmp"})
	if got := a.SavedInstallOptions("install", "wget", false); !slices.Equal(got, []string{"keep-tmp", "verbose"}) {
		t.Errorf("saved = %v", got)
	}
	_ = a.store.SetInstallOptions("install:formula:jq", []string{"build-from-source", "force-bottle"})
	if got := a.SavedInstallOptions("install", "jq", false); len(got) != 0 {
		t.Errorf("a conflicting pair came back: %v", got)
	}
}

func TestInstallOptionChoices(t *testing.T) {
	a, _, _ := dryRunApp(t)
	var ids []string
	for _, o := range a.InstallOptionChoices("install", true) {
		ids = append(ids, o.ID)
	}
	if !slices.Equal(ids, []string{"force", "adopt", "skip-cask-deps", "verbose"}) {
		t.Errorf("cask install options = %v", ids)
	}
}

func TestAssistantInstallWithOptions(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "wget", Client: "Claude", Options: []string{"build_from_source", "head"}})
	if !res.Done {
		t.Fatalf("result = %+v", res)
	}
	if len(e.reasons) != 1 || e.reasons[0] != "install the formula wget using --build-from-source --HEAD, because Claude asked" {
		t.Errorf("the prompt must name the options: %v", e.reasons)
	}
	if len(e.ran) != 1 || strings.Join(e.ran[0], " ") != "install --build-from-source --HEAD wget" {
		t.Errorf("ran %v", e.ran)
	}
}

func TestAssistantInstallSeveralWithOptionsNamesThem(t *testing.T) {
	e := newAssistantEnv(t, allowInstall())
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Client: "Claude", Options: []string{"build_from_source"},
		Packages: []mcpserver.PackageRef{{Name: "a"}, {Name: "b"}}})
	if !res.Done || len(e.reasons) != 1 || e.reasons[0] != "install 2 packages using --build-from-source, because Claude asked: a and b" {
		t.Errorf("res = %+v, prompt = %v", res, e.reasons)
	}
	if len(e.ran) != 2 || e.ran[1][1] != "--build-from-source" {
		t.Errorf("ran %v", e.ran)
	}
}

func TestAssistantInstallOptionsAreLimited(t *testing.T) {
	for name, req := range map[string]mcpserver.ChangeRequest{
		"a flag outside the list": {Action: "install", Name: "wget", Options: []string{"ignore-dependencies"}},
		"a raw flag":              {Action: "install", Name: "wget", Options: []string{"--cc=evil"}},
		"force":                   {Action: "install", Name: "wget", Options: []string{"force"}},
		"on reinstall":            {Action: "reinstall", Name: "wget", Options: []string{"build_from_source"}},
		"repeated":                {Action: "install", Name: "wget", Options: []string{"head", "head"}},
		"source for a cask":       {Action: "install", Name: "firefox", Cask: true, Options: []string{"build_from_source"}},
	} {
		t.Run(name, func(t *testing.T) {
			p := allowInstall()
			p.Tools["reinstall"] = true
			e := newAssistantEnv(t, p)
			req.Client = "Claude"
			res := e.app.assistantChange(context.Background(), req)
			if res.Done || len(e.ran) != 0 || len(e.reasons) != 0 {
				t.Errorf("res = %+v, asked %v, ran %v", res, e.reasons, e.ran)
			}
		})
	}
}

func TestAssistantHeadOnlyForHomebrewsOwnTaps(t *testing.T) {
	p := allowInstall()
	p.OtherTaps = true
	e := newAssistantEnv(t, p)
	e.taps = map[string]string{"tool": "someone/tools"}
	res := e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "tool", Client: "Claude", Options: []string{"head"}})
	if res.Done || !strings.Contains(res.Message, "only allowed for Homebrew's own taps") || len(e.reasons) != 0 {
		t.Errorf("res = %+v, asked %v", res, e.reasons)
	}
	res = e.app.assistantChange(context.Background(), mcpserver.ChangeRequest{Action: "install", Name: "tool", Client: "Claude", Options: []string{"build_from_source"}})
	if !res.Done {
		t.Errorf("building from source from another tap the user allowed should work: %+v", res)
	}
}
