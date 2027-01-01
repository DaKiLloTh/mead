package mcpserver

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/store"
)

// TestRealReadsHomebrew asks this machine's Homebrew, read-only. It takes a
// minute or two, so it only runs when MEAD_REAL_BREW is set, as CI does in a
// step of its own. TestRealReadsAFakeHomebrew runs the same reads every time.
func TestRealReadsHomebrew(t *testing.T) {
	if os.Getenv("MEAD_REAL_BREW") == "" {
		t.Skip("set MEAD_REAL_BREW=1 to ask this machine's Homebrew")
	}
	if _, err := brew.ResolveBrewPath(); err != nil {
		t.Skip("Homebrew isn't installed")
	}
	t.Setenv("HOMEBREW_NO_AUTO_UPDATE", "1")
	// Homebrew writes warnings in GitHub's format when this is set.
	t.Setenv("GITHUB_ACTIONS", "")
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	readEverything(ctx, t, &Real{UserData: func() store.UserData { return data }, PermissionsPath: filepath.Join(t.TempDir(), "a.json")})
}

// readEverything makes every read an assistant can ask for.
func readEverything(ctx context.Context, t *testing.T, r *Real) {
	t.Helper()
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
	if _, err := r.Changes(ctx, time.Now().AddDate(0, 0, -30), time.Now()); err != nil {
		t.Error(err)
	}
	if _, err := r.Services(ctx); err != nil {
		t.Error(err)
	}
	if _, err := r.Doctor(ctx); err != nil {
		t.Error(err)
	}
	if _, err := r.Plan(ctx); err != nil {
		t.Error(err)
	}
	if why, err := r.WhyInstalled(ctx, "wget", false); err != nil || why.Name != "wget" || why.NeededBy == nil {
		t.Errorf("WhyInstalled = %+v, %v", why, err)
	}
	if d, err := r.DiskUsage(ctx); err != nil || d.DownloadCache == "" {
		t.Errorf("DiskUsage = %+v, %v", d, err)
	}
	if l, err := r.Leftovers(ctx); err != nil || l == nil {
		t.Errorf("Leftovers = %v, %v", l, err)
	}
	// It looks at every installed package, however many that is: a CI runner's
	// Homebrew can have none, so that is not a failure.
	if c, err := r.CleanupSuggestions(ctx); err != nil || c.Checked != len(installedPkgs) || c.Suggestions == nil {
		t.Errorf("CleanupSuggestions = %+v, %v", c, err)
	}
	// What's installed varies, so check that a Brewfile of this Mac reads
	// back as installed.
	bf, err := r.Brewfile(ctx, "")
	if err != nil {
		t.Error(err)
	}
	if c, err := r.CheckBrewfile(ctx, bf+"brew \"no-such-formula-xyz\"\n"); err != nil || len(c.Missing) != 1 || c.Missing[0].Name != "no-such-formula-xyz" {
		t.Errorf("CheckBrewfile = %+v, %v", c, err)
	}
	if len(r.Collections()) == 0 {
		t.Error("no collections")
	}
	if o, err := r.Outlook(ctx); err != nil || o == nil {
		t.Errorf("Outlook = %v, %v", o, err)
	}
	if rep, err := r.Setup(ctx); err != nil || len(rep.Checks) != 8 {
		t.Errorf("Setup = %v, %v", rep, err)
	}
	if _, err := r.Broken(ctx); err != nil {
		t.Error(err)
	}
	for _, p := range installedPkgs {
		if !p.Cask {
			// Installed formulae list their commands, read from disk.
			d, err := r.Info(ctx, p.Name, false)
			if err != nil || !d.Installed {
				t.Errorf("Info(%s) = %+v, %v", p.Name, d, err)
			}
			break
		}
	}
	if c, err := r.Casks(ctx); err != nil || c == nil || c.Issues == nil {
		t.Errorf("Casks = %+v, %v", c, err)
	}
	if tr, err := r.Trust(ctx); err != nil || tr == nil || tr.Trusted == nil || tr.UntrustedTaps == nil {
		t.Errorf("Trust = %+v, %v", tr, err)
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
