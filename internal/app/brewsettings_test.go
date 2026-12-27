package app

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/brew"
)

// Goes through the App methods with a throwaway HOME. brew --prefix is the
// only brew command involved and it only reads.
func TestMirrorSettingsRoundTrip(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", "")
	t.Setenv("HOMEBREW_XDG_CONFIG_HOME", "")
	t.Setenv("HOMEBREW_NO_AUTO_UPDATE", "1")
	a := &App{ctx: context.Background()}

	if err := a.SetBrewSetting("HOMEBREW_BOTTLE_DOMAIN", "http://insecure.example"); err == nil {
		t.Fatal("an http mirror should be refused")
	}
	if err := a.SetBrewSetting("HOMEBREW_BOTTLE_DOMAIN", "https://mirrors.ustc.edu.cn/homebrew-bottles"); err != nil {
		t.Fatal(err)
	}
	if err := a.SetBrewSetting("https_proxy", "http://127.0.0.1:7890"); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(home, ".homebrew", "brew.env")
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if want := "HOMEBREW_BOTTLE_DOMAIN=https://mirrors.ustc.edu.cn/homebrew-bottles\nhttps_proxy=http://127.0.0.1:7890\n"; string(raw) != want {
		t.Errorf("got %q", raw)
	}
	if info, _ := os.Stat(file); info.Mode().Perm() != 0o600 {
		t.Errorf("mode %v", info.Mode().Perm())
	}

	settings, err := a.BrewSettings()
	if err != nil {
		t.Fatal(err)
	}
	var found brew.Setting
	for _, s := range settings.Settings {
		if s.Name == "HOMEBREW_BOTTLE_DOMAIN" {
			found = s
		}
	}
	if !found.InUserFile || !strings.HasPrefix(found.Value, "https://mirrors.ustc") || settings.Path != "~/.homebrew/brew.env" {
		t.Errorf("got %+v at %s", found, settings.Path)
	}

	if err := a.ResetBrewSetting("HOMEBREW_BOTTLE_DOMAIN"); err != nil {
		t.Fatal(err)
	}
	if raw, _ := os.ReadFile(file); strings.Contains(string(raw), "BOTTLE") {
		t.Errorf("not removed: %q", raw)
	}
}
