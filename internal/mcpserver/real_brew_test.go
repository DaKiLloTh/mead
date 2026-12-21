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

// TestRealReadsHomebrew asks this machine's Homebrew, read-only. The only
// change it asks for is uninstalling a formula that doesn't exist.
func TestRealReadsHomebrew(t *testing.T) {
	if _, err := brew.ResolveBrewPath(); err != nil {
		t.Skip("Homebrew isn't installed")
	}
	t.Setenv("HOMEBREW_NO_AUTO_UPDATE", "1")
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
	if _, err := r.Change(ctx, "uninstall", "mead-not-a-real-formula", false); err == nil {
		t.Error("uninstalling a formula that doesn't exist worked")
	}
	if _, err := r.Change(ctx, "untap", "x", false); err == nil {
		t.Error("untap was allowed")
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
