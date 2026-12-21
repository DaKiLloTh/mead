package mcpserver

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/store"
)

// TestRealReadsHomebrew asks this machine's Homebrew, read-only.
func TestRealReadsHomebrew(t *testing.T) {
	if _, err := brew.ResolveBrewPath(); err != nil {
		t.Skip("Homebrew isn't installed")
	}
	t.Setenv("HOMEBREW_NO_AUTO_UPDATE", "1")
	// Homebrew writes warnings in GitHub's format when this is set.
	t.Setenv("GITHUB_ACTIONS", "")
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	r := &Real{UserData: func() store.UserData { return data }, PermissionsPath: filepath.Join(t.TempDir(), "a.json")}

	installedPkgs, err := r.Installed(ctx)
	if err != nil {
		t.Fatal(err)
	}
	health, err := r.Health(ctx)
	if err != nil || !strings.Contains(health.Homebrew, "Homebrew") || health.Formulae+health.Casks != len(installedPkgs) {
		t.Errorf("Health = %+v, %v; %d installed", health, err, len(installedPkgs))
	}
	if _, err := r.Outdated(ctx); err != nil {
		t.Error(err)
	}
	found, err := r.Search(ctx, "wget")
	if err != nil || len(found) == 0 || found[0].Name != "wget" {
		t.Errorf("Search = %+v, %v", found, err)
	}
	info, err := r.Info(ctx, "wget", false)
	if err != nil || info.Name != "wget" || info.Homepage == "" {
		t.Errorf("Info = %+v, %v", info, err)
	}
	if _, err := r.Info(ctx, "--force", false); err == nil {
		t.Error("Info took a flag as a name")
	}
	tools, err := r.Tools(ctx, []string{"sh", "mead-no-such-command"})
	if err != nil || len(tools) != 2 || tools[0].Path == "" || tools[1].Status != ToolUnknown {
		t.Errorf("Tools = %+v, %v", tools, err)
	}
	if _, err := r.Changes(ctx, time.Now().AddDate(0, 0, -30)); err != nil {
		t.Error(err)
	}
	if _, err := r.Services(ctx); err != nil {
		t.Error(err)
	}
	if _, err := r.Doctor(ctx); err != nil {
		t.Error(err)
	}
	if _, err := r.Broken(ctx); err != nil {
		t.Error(err)
	}
	if v, err := r.Verify(ctx); err != nil || v == nil {
		t.Errorf("Verify = %+v, %v", v, err)
	}
	if commands, _ := brew.RunBrew(ctx, "commands"); strings.Contains(commands, "\nvulns\n") {
		if _, err := r.Vulnerable(ctx); err != nil {
			t.Error(err)
		}
	}
	if r.Permissions().Allows("install") {
		t.Error("changes were allowed without the file")
	}
}

func TestNewRealReadsMeadsData(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	r := NewReal()
	if got := r.UserData(); got.Favorites == nil || len(got.History) != 0 {
		t.Errorf("UserData = %+v", got)
	}
	if !strings.HasSuffix(r.PermissionsPath, filepath.Join("mead", "assistants.json")) {
		t.Errorf("PermissionsPath = %q", r.PermissionsPath)
	}
}
