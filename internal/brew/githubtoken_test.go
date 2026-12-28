package brew

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/redact"
)

// A made-up token, never a real one.
const fakeToken = "ghp_" + "Fake1Fake1Fake1Fake1Fake1Fake1Fake1"

func tokenInEnv(env []string, name string) (string, int) {
	val, n := "", 0
	for _, kv := range env {
		if v, ok := strings.CutPrefix(kv, name+"="); ok {
			val, n = v, n+1
		}
	}
	return val, n
}

func TestEnvWithoutATokenSetsNone(t *testing.T) {
	t.Setenv("HOMEBREW_GITHUB_API_TOKEN", "")
	redact.SetSecret("")
	if v, _ := tokenInEnv(Env(), "HOMEBREW_GITHUB_API_TOKEN"); v != "" {
		t.Errorf("got %q", v)
	}
}

func TestEnvPassesTheSavedTokenToBrewOnce(t *testing.T) {
	t.Setenv("HOMEBREW_GITHUB_API_TOKEN", "from-the-terminal")
	redact.SetSecret(fakeToken)
	t.Cleanup(func() { redact.SetSecret("") })
	for name, env := range map[string][]string{"Env": Env(), "EnvAllowingAutoUpdate": EnvAllowingAutoUpdate()} {
		v, n := tokenInEnv(env, "HOMEBREW_GITHUB_API_TOKEN")
		if v != fakeToken || n != 1 {
			t.Errorf("%s: value %q seen %d times, want the saved token once", name, v, n)
		}
	}
}

// What brew prints to stderr when it fails is shown to the user, so a token in it must not be.
func TestBrewErrorsDoNotCarryTheToken(t *testing.T) {
	dir := t.TempDir()
	script := filepath.Join(dir, "brew")
	body := "#!/bin/sh\necho \"curl: auth failed for $HOMEBREW_GITHUB_API_TOKEN\" >&2\nexit 1\n"
	if err := os.WriteFile(script, []byte(body), 0o755); err != nil {
		t.Fatal(err)
	}
	real := brewPath
	brewPath = script
	t.Cleanup(func() { brewPath = real })
	redact.SetSecret(fakeToken)
	t.Cleanup(func() { redact.SetSecret("") })

	_, err := RunBrew(context.Background(), "config")
	if err == nil {
		t.Fatal("expected an error")
	}
	if strings.Contains(err.Error(), fakeToken) || !strings.Contains(err.Error(), "auth failed") {
		t.Errorf("error = %q", err)
	}
}
