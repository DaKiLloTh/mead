package mcpserver

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/installpreview"
	"mead/internal/projectscan"
	"mead/internal/security"
	"mead/internal/setupcheck"
)

func TestScanProjectThroughTheServer(t *testing.T) {
	f := newFake()
	got, isErr := call(t, connect(t, f), "scan_project", map[string]any{"path": "/Users/sam/app"})
	if isErr {
		t.Fatal(got)
	}
	var out ProjectAnswer
	if err := json.Unmarshal([]byte(got), &out); err != nil {
		t.Fatal(err)
	}
	if strings.Join(out.Install, " ") != "node@22" || !out.Untrusted || !strings.Contains(out.ForThePerson, "Set up a project") {
		t.Errorf("answer = %s", got)
	}
	if len(f.scanned) != 1 || f.scanned[0] != "/Users/sam/app" {
		t.Errorf("scanned = %v", f.scanned)
	}
	if !strings.Contains(got, `"manager": "asdf"`) || !strings.Contains(got, `".env"`) {
		t.Errorf("answer = %s", got)
	}
}

func TestScanProjectNeedsAPathAndReportsErrors(t *testing.T) {
	if got, isErr := call(t, connect(t, newFake()), "scan_project", map[string]any{"path": "  "}); !isErr || !strings.Contains(got, "full path") {
		t.Errorf("blank path = %s, %v", got, isErr)
	}
	c := connect(t, &fake{perms: newFake().perms, err: errors.New("no such folder")})
	if got, isErr := call(t, c, "scan_project", map[string]any{"path": "/x"}); !isErr || !strings.Contains(got, "no such folder") {
		t.Errorf("error = %s, %v", got, isErr)
	}
}

func TestScanProjectIsPrivateAndOffUntilTurnedOn(t *testing.T) {
	if DefaultPermissions().Allows(ScanProject) {
		t.Error("scan_project is on by default")
	}
	if DefaultPermissions().WithDefaults().Tools[ScanProject] {
		t.Error("Settings would show scan_project on")
	}
	f := newFake()
	c := connect(t, f)
	f.perms.Tools[ScanProject] = false
	got, isErr := call(t, c, "scan_project", map[string]any{"path": "/x"})
	if !isErr || len(f.scanned) != 0 {
		t.Errorf("scanned with the switch off: %s, %v", got, f.scanned)
	}
	if !contains(ReadTools, ScanProject) {
		t.Error("scan_project is not a read tool")
	}
}

func contains(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

func TestNothingToInstallSaysSo(t *testing.T) {
	a := &ProjectAnswer{Plan: &projectscan.Plan{Items: []projectscan.Item{{Tool: "go", Status: projectscan.StatusInstalled}}}}
	a.describeInstall()
	if len(a.Install) != 0 || !strings.Contains(a.ForThePerson, "Nothing is left") {
		t.Errorf("answer = %+v", a)
	}
}

// projectSource is a Mac with nothing on it and a few formulae to offer.
func projectSource() *projectscan.Source {
	return &projectscan.Source{
		Installed: func(context.Context) ([]brew.BrewPackage, error) { return nil, nil },
		Formulae:  func(context.Context) ([]string, error) { return []string{"node@22", "node", "jq"}, nil },
		Setup:     func(context.Context) setupcheck.Report { return setupcheck.Report{Prefix: "/opt/homebrew"} },
		Home:      "/Users/none",
		Find:      func(string, string) string { return "" },
		Exists:    func(string) bool { return false },
	}
}

// emptyPreviewer previews nothing, so a test of something else doesn't ask
// this machine's Homebrew or the internet.
func emptyPreviewer() *installpreview.Previewer {
	return &installpreview.Previewer{
		Brew: func(context.Context, ...string) (string, error) { return `{"formulae":[],"casks":[]}`, nil },
		Plan: func(context.Context, []string, []string) (brew.InstallPlan, error) { return brew.InstallPlan{}, nil },
		Scan: func(context.Context, []brew.BrewPackage) ([]security.VulnResult, error) { return nil, nil },
	}
}

func TestRealScanProjectReadsFilesAndPreviewsTheSet(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "app")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(dir, ".nvmrc"), []byte("22\n"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, ".env"), []byte("TOKEN=hunter2\n"), 0o644)
	r := &Real{ProjectSource: projectSource(), Previewer: &installpreview.Previewer{
		Brew: func(_ context.Context, args ...string) (string, error) {
			if args[0] == "trust" {
				return `{"taps":[],"formulae":[],"casks":[]}`, nil
			}
			return `{"formulae":[{"name":"node@22","full_name":"node@22","tap":"homebrew/core","versions":{"stable":"22.1"},"bottle":{"stable":{"files":{}}}}],"casks":[]}`, nil
		},
		Plan: func(context.Context, []string, []string) (brew.InstallPlan, error) {
			return brew.InstallPlan{Packages: []brew.PlannedInstall{{Name: "node@22", Size: "10MB"}}}, nil
		},
		Scan: func(context.Context, []brew.BrewPackage) ([]security.VulnResult, error) { return nil, nil },
	}}
	got, err := r.ScanProject(context.Background(), dir)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(got)
	if strings.Contains(string(raw), "hunter2") {
		t.Errorf("a secret is in the answer: %s", raw)
	}
	if len(got.Plan.Items) != 1 || got.Plan.Items[0].Formula != "node@22" || got.InstallPreview == nil || len(got.InstallPreview.Items) == 0 {
		t.Errorf("answer = %s", raw)
	}
	if len(got.Plan.Skipped) != 1 || got.Plan.Skipped[0].Path != ".env" {
		t.Errorf("skipped = %+v", got.Plan.Skipped)
	}

	// A folder with nothing to install has no preview to work out.
	empty := t.TempDir()
	got, err = r.ScanProject(context.Background(), empty)
	if err != nil || got.InstallPreview != nil || len(got.Plan.Items) != 0 {
		t.Errorf("empty = %+v, %v", got, err)
	}
	if _, err := r.ScanProject(context.Background(), "relative/path"); err == nil {
		t.Error("scanned a relative path")
	}
}

func TestRealScanProjectWhenThePreviewFails(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "app")
	_ = os.MkdirAll(dir, 0o755)
	_ = os.WriteFile(filepath.Join(dir, ".nvmrc"), []byte("22\n"), 0o644)
	r := &Real{ProjectSource: projectSource(), Previewer: &installpreview.Previewer{
		Brew: func(context.Context, ...string) (string, error) { return "", errors.New("offline") },
		Plan: func(context.Context, []string, []string) (brew.InstallPlan, error) {
			return brew.InstallPlan{}, errors.New("offline")
		},
	}}
	got, err := r.ScanProject(context.Background(), dir)
	if err != nil {
		t.Fatal(err)
	}
	// The plan still comes; only the sizes are missing, and it says why.
	if got.InstallPreview == nil && !strings.Contains(got.PreviewNote, "couldn't") {
		t.Errorf("note = %q", got.PreviewNote)
	}
	if len(got.Plan.Items) != 1 {
		t.Errorf("plan = %+v", got.Plan)
	}
}
