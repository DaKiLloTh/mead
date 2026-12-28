package app

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/store"
)

// caskApp is an App over a fake Caskroom and app folder in a temp dir.
func caskApp(t *testing.T) (*App, string, string) {
	t.Helper()
	root := t.TempDir()
	caskroom := filepath.Join(root, "Caskroom")
	apps := filepath.Join(root, "Applications")
	for _, d := range []string{caskroom, apps} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	a := &App{store: store.NewInMemory(), caskroom: caskroom}
	a.caskCheckOptions = func(o *brew.CaskCheckOptions) {
		o.AppDir = apps
		o.ReceiptsDir = filepath.Join(root, "receipts")
		o.ReadVersion = func(string) string { return "" }
	}
	return a, caskroom, apps
}

func addCask(t *testing.T, caskroom, apps, name, appName string, present bool) {
	t.Helper()
	dir := filepath.Join(caskroom, name, "1.0")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(apps, appName)
	if present {
		if err := os.MkdirAll(target, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(target, filepath.Join(dir, appName)); err != nil {
		t.Fatal(err)
	}
	receipt := `{"source":{"bundle_short_version":"1.0"},"uninstall_artifacts":[{"app":["` + appName + `"]}]}`
	if err := os.MkdirAll(filepath.Join(caskroom, name, ".metadata"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(caskroom, name, ".metadata", "INSTALL_RECEIPT.json"), []byte(receipt), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestCheckCasksFindsADeletedAppAndRemembersASkip(t *testing.T) {
	a, caskroom, apps := caskApp(t)
	addCask(t, caskroom, apps, "firefox", "Firefox.app", false)
	addCask(t, caskroom, apps, "slack", "Slack.app", true)
	got, err := a.checkCasks(t.Context())
	if err != nil || got.Checked != 2 || len(got.Issues) != 1 || got.Issues[0].Name != "firefox" || got.Broken() != 1 {
		t.Fatalf("got %+v, %v", got, err)
	}
	if err := a.SetCaskSkipped("firefox", true); err != nil {
		t.Fatal(err)
	}
	got, _ = a.checkCasks(t.Context())
	if len(got.Issues) != 1 || !got.Issues[0].Skipped || got.Broken() != 0 {
		t.Errorf("skipped: %+v", got)
	}
	if err := a.SetCaskSkipped("firefox", false); err != nil {
		t.Fatal(err)
	}
	if got, _ = a.checkCasks(t.Context()); got.Broken() != 1 {
		t.Errorf("looked at again: %+v", got)
	}
	if err := a.SetCaskSkipped("--evil", true); err == nil {
		t.Error("accepted a name that isn't one")
	}
}

func TestCheckCasksUsesTheAppFolderFromSettings(t *testing.T) {
	a, caskroom, apps := caskApp(t)
	custom := filepath.Join(filepath.Dir(apps), "Mine")
	_ = a.store.SetCaskAppDir(custom)
	a.caskCheckOptions = func(o *brew.CaskCheckOptions) { o.ReadVersion = func(string) string { return "" } }
	// No link in the version folder, so the settings folder is the only hint.
	dir := filepath.Join(caskroom, "tool", "1.0")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(dir, "keep"), []byte("x"), 0o644)
	_ = os.MkdirAll(filepath.Join(caskroom, "tool", ".metadata"), 0o755)
	_ = os.WriteFile(filepath.Join(caskroom, "tool", ".metadata", "INSTALL_RECEIPT.json"), []byte(`{"uninstall_artifacts":[{"app":["Tool.app"]}]}`), 0o644)
	got, _ := a.checkCasks(t.Context())
	if len(got.Issues) != 1 || got.Issues[0].Folder != custom {
		t.Fatalf("got %+v", got)
	}
}

func commandApp(t *testing.T, services string) *App {
	t.Helper()
	prefix := t.TempDir()
	keg := filepath.Join(prefix, "opt", "tool")
	for _, d := range []string{filepath.Join(keg, "bin"), filepath.Join(prefix, "bin")} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(keg, "bin", "tool"), []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(keg, "bin", "tool"), filepath.Join(prefix, "bin", "tool")); err != nil {
		t.Fatal(err)
	}
	a, _, _ := tryApp(t, `if [ "$1" = --prefix ]; then if [ -n "$2" ]; then echo '`+keg+`'; else echo '`+prefix+`'; fi; exit 0; fi
exit 1`)
	a.services = func(context.Context) ([]brew.Service, error) {
		if services == "" {
			return nil, nil
		}
		return []brew.Service{{Name: services}}, nil
	}
	return a
}

func TestFormulaCommandsListsWhatItInstalled(t *testing.T) {
	a := commandApp(t, "")
	got, err := a.FormulaCommands("tool")
	if err != nil || !got.Installed || len(got.Commands) != 1 || got.Commands[0].Name != "tool" || !got.Commands[0].OnPath || got.IsService {
		t.Fatalf("got %+v, %v", got, err)
	}
	if _, err := a.FormulaCommands("--bad"); err == nil {
		t.Error("accepted a bad name")
	}
}

func TestFormulaCommandsMarksAServiceFormula(t *testing.T) {
	a := commandApp(t, "tool")
	got, err := a.FormulaCommands("tool")
	if err != nil || !got.IsService {
		t.Fatalf("got %+v, %v", got, err)
	}
}

func TestOpenCommandInTerminalTypesOnlyTheFormulasCommands(t *testing.T) {
	a := commandApp(t, "")
	var lines []string
	a.openTerminal = func(line string) error { lines = append(lines, line); return nil }
	if err := a.OpenCommandInTerminal("tool", "tool"); err != nil || len(lines) != 1 || lines[0] != "tool" {
		t.Fatalf("lines %v, %v", lines, err)
	}
	for _, bad := range []string{"rm", "tool; rm -rf ~", "$(id)"} {
		if err := a.OpenCommandInTerminal("tool", bad); err == nil {
			t.Errorf("%q was accepted", bad)
		}
	}
	if err := a.OpenCommandInTerminal("--x", "tool"); err == nil {
		t.Error("bad formula name accepted")
	}
	if len(lines) != 1 {
		t.Errorf("opened Terminal for something else: %v", lines)
	}
}

func TestOpenCommandInTerminalDoesNothingInADryRun(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a := commandApp(t, "")
	a.openTerminal = func(string) error { t.Fatal("opened Terminal"); return nil }
	if err := a.OpenCommandInTerminal("tool", "tool"); err != nil {
		t.Error(err)
	}
}

func TestTerminalScriptTypesTheLineAndNeverRunsIt(t *testing.T) {
	line := `'/opt/x y/bin/it'\''s'`
	script := terminalScript(line)
	if !strings.Contains(script, "print -z --") || !strings.Contains(script, `exec "$SHELL" -il`) {
		t.Errorf("script:\n%s", script)
	}
	// The line only appears quoted, as data in a variable and an echo.
	quoted := `'` + strings.ReplaceAll(line, `'`, `'\''`) + `'`
	if strings.Count(script, quoted) != 3 {
		t.Errorf("the quoted line appears %d times", strings.Count(script, quoted))
	}
	for _, l := range strings.Split(script, "\n") {
		if strings.TrimSpace(l) == line {
			t.Errorf("the line stands alone as a command: %q", l)
		}
	}
	// zsh checks the syntax and runs nothing.
	if zsh, err := exec.LookPath("zsh"); err == nil {
		path := filepath.Join(t.TempDir(), "s.command")
		_ = os.WriteFile(path, []byte(script), 0o600)
		if out, err := exec.Command(zsh, "-n", path).CombinedOutput(); err != nil {
			t.Errorf("zsh -n: %v\n%s", err, out)
		}
	}
}

func TestCheckCasksThroughTheApp(t *testing.T) {
	a, caskroom, apps := caskApp(t)
	a.ctx = context.Background()
	addCask(t, caskroom, apps, "firefox", "Firefox.app", false)
	got, err := a.CheckCasks()
	if err != nil || len(got.Issues) != 1 || got.Issues[0].Name != "firefox" {
		t.Fatalf("got %+v, %v", got, err)
	}
}

// A fake open that records what it was asked, so nothing opens.
func TestOpenTerminalWithHandsTheScriptToOpen(t *testing.T) {
	bin := t.TempDir()
	log := filepath.Join(bin, "log")
	script := "#!/bin/sh\necho \"$@\" > '" + log + "'\ncp \"$3\" '" + log + ".script'\n"
	if err := os.WriteFile(filepath.Join(bin, "open"), []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
	if err := openTerminalWith("rg"); err != nil {
		t.Fatal(err)
	}
	args, _ := os.ReadFile(log)
	if !strings.HasPrefix(string(args), "-a Terminal ") || !strings.Contains(string(args), ".command") {
		t.Errorf("open was called with %q", args)
	}
	body, _ := os.ReadFile(log + ".script")
	if !strings.Contains(string(body), "'rg'") {
		t.Errorf("script:\n%s", body)
	}
}

func TestOpenTerminalWithReportsAFailure(t *testing.T) {
	bin := t.TempDir()
	if err := os.WriteFile(filepath.Join(bin, "open"), []byte("#!/bin/sh\nexit 1\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
	if err := openTerminalWith("rg"); err == nil {
		t.Error("a failed open wasn't reported")
	}
}
