package app

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/projectscan"
	"mead/internal/setupcheck"
	"mead/internal/store"
)

// projectApp is an App on a Mac with nothing installed but jq, which has
// every formula this test names, and a runner that starts nothing.
func projectApp(t *testing.T) (*App, *fakeJobs) {
	t.Helper()
	f := &fakeJobs{}
	src := &projectscan.Source{
		Installed: func(context.Context) ([]brew.BrewPackage, error) {
			return []brew.BrewPackage{{Name: "jq", InstalledVersion: "1.7"}}, nil
		},
		Formulae: func(context.Context) ([]string, error) { return []string{"node@22", "node", "jq", "wget", "pnpm"}, nil },
		Setup:    func(context.Context) setupcheck.Report { return setupcheck.Report{Prefix: "/opt/homebrew"} },
		Home:     "/Users/none",
		Find:     func(string, string) string { return "" },
		Exists:   func(string) bool { return false },
	}
	return &App{store: store.NewInMemory(), runner: f, projectSrc: src, ctx: context.Background()}, f
}

func projectFolder(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "web-app")
	for name, text := range files {
		p := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func TestScanProjectThroughTheApp(t *testing.T) {
	a, _ := projectApp(t)
	dir := projectFolder(t, map[string]string{".nvmrc": "22\n", "Makefile": "x:\n\tjq .\n", ".env": "SECRET=abc\n"})
	plan, err := a.ScanProject(dir)
	if err != nil {
		t.Fatal(err)
	}
	status := map[string]string{}
	for _, it := range plan.Items {
		status[it.Tool] = it.Status
	}
	if status["node"] != projectscan.StatusInstall || status["jq"] != projectscan.StatusInstalled {
		t.Errorf("status = %v", status)
	}
	if len(plan.Skipped) != 1 || plan.Skipped[0].Path != ".env" || len(plan.Files) != 2 {
		t.Errorf("files = %+v, skipped = %+v", plan.Files, plan.Skipped)
	}
	// A file stands for its folder, and ~ is the home folder.
	if p, err := a.ScanProject(filepath.Join(dir, ".nvmrc")); err != nil || p.Path != dir {
		t.Errorf("file: %+v, %v", p, err)
	}
	if _, err := a.ScanProject(filepath.Join(dir, "nope")); err == nil {
		t.Error("scanned a folder that isn't there")
	}
	if got := expandHome("~/Code/app"); !strings.HasSuffix(got, "/Code/app") || strings.HasPrefix(got, "~") {
		t.Errorf("expandHome = %q", got)
	}
	if expandHome(" /a/b ") != "/a/b" {
		t.Error("expandHome kept the space")
	}
}

func TestPickProjectFolder(t *testing.T) {
	a, _ := projectApp(t)
	old := askOpenFolder
	t.Cleanup(func() { askOpenFolder = old })
	askOpenFolder = func(string) (string, error) { return "/Users/sam/app", nil }
	if got, err := a.PickProjectFolder(); err != nil || got != "/Users/sam/app" {
		t.Errorf("got %q, %v", got, err)
	}
	askOpenFolder = func(string) (string, error) { return "", errors.New("cancelled") }
	if _, err := a.PickProjectFolder(); err == nil {
		t.Error("lost the error")
	}
}

func TestPreviewProjectThroughTheApp(t *testing.T) {
	a, _ := previewApp(t)
	got, err := a.PreviewProject([]string{"zbar"})
	if err != nil || len(got.Items) != 1 {
		t.Fatalf("got %+v, %v", got, err)
	}
	for name, names := range map[string][]string{"none": nil, "too many": make([]string, maxProjectTools+1), "a flag": {"--force"}, "another tap": {"acme/tools/x"}} {
		if _, err := a.PreviewProject(names); err == nil {
			t.Errorf("%s was previewed", name)
		}
	}
}

func TestInstallProjectStartsOneJob(t *testing.T) {
	a, f := projectApp(t)
	dir := projectFolder(t, map[string]string{"package.json": "{}"})
	if id := a.InstallProject(dir, []string{"node@22", "pnpm"}, false); id != "job" {
		t.Fatalf("id = %q, failures %v", id, f.failures)
	}
	if len(f.args) != 1 || strings.Join(f.args[0], " ") != "install --formula node@22 pnpm" {
		t.Errorf("args = %v", f.args)
	}
	if !strings.Contains(f.titles[0], "web-app") || !strings.Contains(f.titles[0], "node@22, pnpm") {
		t.Errorf("title = %q", f.titles[0])
	}
	if _, err := os.Stat(filepath.Join(dir, "Brewfile")); err == nil {
		t.Error("wrote a Brewfile that wasn't asked for")
	}
	// History gets one line per tool, with how it went.
	f.onDone(true)
	h := a.store.Snapshot().History
	if len(h) != 2 || h[0].Action != "install" || !h[0].Success || h[0].Name != "node@22" {
		t.Errorf("history = %+v", h)
	}
}

func TestInstallProjectWritesABrewfileOnlyWhenAsked(t *testing.T) {
	a, f := projectApp(t)
	dir := projectFolder(t, map[string]string{"package.json": "{}"})
	if id := a.InstallProject(dir, []string{"node@22"}, true); id != "job" {
		t.Fatalf("id = %q, failures %v", id, f.failures)
	}
	data, err := os.ReadFile(filepath.Join(dir, "Brewfile"))
	if err != nil || !strings.Contains(string(data), `brew "node@22"`) {
		t.Errorf("Brewfile = %q, %v", data, err)
	}
	// A second time doesn't replace it, and no job starts.
	f.failures, f.titles = nil, nil
	if id := a.InstallProject(dir, []string{"jq"}, true); id != "failed" || !strings.Contains(f.failures[0], "already has a Brewfile") || len(f.titles) != 0 {
		t.Errorf("id = %q, %v, %v", id, f.failures, f.titles)
	}
	if data, _ := os.ReadFile(filepath.Join(dir, "Brewfile")); strings.Contains(string(data), "jq") {
		t.Error("replaced the Brewfile")
	}
}

func TestInstallProjectInDryRunWritesNothing(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, f := projectApp(t)
	dir := projectFolder(t, map[string]string{"package.json": "{}"})
	if id := a.InstallProject(dir, []string{"node@22"}, true); id != "job" {
		t.Fatalf("id = %q, %v", id, f.failures)
	}
	if _, err := os.Stat(filepath.Join(dir, "Brewfile")); err == nil {
		t.Error("wrote a Brewfile in dry run")
	}
}

func TestInstallProjectRefusals(t *testing.T) {
	a, f := projectApp(t)
	dir := projectFolder(t, map[string]string{"package.json": "{}"})
	for name, names := range map[string][]string{"none": nil, "too many": make([]string, maxProjectTools+1), "a flag": {"--force"}, "another tap": {"acme/tools/x"}, "a path": {"../x"}} {
		if id := a.InstallProject(dir, names, false); id != "failed" {
			t.Errorf("%s started %q", name, id)
		}
	}
	if len(f.titles) != 0 {
		t.Errorf("started %v", f.titles)
	}
	if id := a.InstallProject(filepath.Join(dir, "gone"), []string{"jq"}, true); id != "failed" {
		t.Error("wrote a Brewfile into a folder that isn't there")
	}
}

func TestDroppedProject(t *testing.T) {
	dir := projectFolder(t, map[string]string{"package.json": "{}"})
	if got := droppedProject([]string{"/no/such", dir}); got != dir {
		t.Errorf("folder = %q", got)
	}
	if got := droppedProject([]string{filepath.Join(dir, "package.json")}); got != dir {
		t.Errorf("file = %q", got)
	}
	if droppedProject(nil) != "" || droppedProject([]string{"/no/such"}) != "" {
		t.Error("found a folder where there is none")
	}
	// Nothing to say when nothing was dropped, and no window to say it to in a test.
	a, _ := projectApp(t)
	a.onFilesDropped(nil)
	a.onFilesDropped([]string{dir})
}
