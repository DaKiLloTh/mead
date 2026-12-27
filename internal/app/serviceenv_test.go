package app

import (
	"os"
	"path/filepath"
	"testing"
)

// Uses a throwaway HOME and never starts or restarts a service.
func TestServiceEnvThroughApp(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", "")
	t.Setenv("HOMEBREW_XDG_CONFIG_HOME", "")
	a := &App{}

	got, err := a.ServiceEnv("redis")
	if err != nil || got.Exists || got.Path != "~/.homebrew/services/redis.env" {
		t.Fatalf("before: %+v, %v", got, err)
	}
	if err := a.SetServiceEnv("redis", "PORT=6380\nTZ=UTC"); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(home, ".homebrew", "services", "redis.env")
	if raw, _ := os.ReadFile(file); string(raw) != "PORT=6380\nTZ=UTC\n" {
		t.Errorf("file: %q", raw)
	}
	if info, _ := os.Stat(file); info.Mode().Perm() != 0o600 {
		t.Errorf("mode %v", info.Mode().Perm())
	}
	if got, _ := a.ServiceEnv("redis"); !got.Exists || got.Text != "PORT=6380\nTZ=UTC\n" {
		t.Errorf("after: %+v", got)
	}

	if a.SetServiceEnv("redis", "oops") == nil || a.SetServiceEnv("../evil", "A=1") == nil {
		t.Error("want errors for a bad line and a bad name")
	}
	if _, err := a.ServiceEnv("a/b"); err == nil {
		t.Error("want an error for a bad name")
	}
	if err := a.SetServiceEnv("redis", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Error("file should be removed")
	}
}
