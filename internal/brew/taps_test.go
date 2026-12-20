package brew

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Trimmed from `brew tap-info --json --installed` on Homebrew 7.0.21.
const tapInfoJSON = `[
  {"name": "hashicorp/tap", "official": false, "trusted": false, "formula_names": ["a", "b"], "cask_tokens": ["c"], "remote": "https://github.com/hashicorp/homebrew-tap", "last_commit": "2 weeks ago"},
  {"name": "dakilloth/mead", "official": false, "trusted": true, "formula_names": [], "cask_tokens": ["mead"], "remote": "https://github.com/DaKiLloTh/homebrew-mead", "last_commit": "4 days ago"},
  {"name": "homebrew/core", "official": true, "trusted": true},
  {"name": "homebrew/cask", "official": true, "trusted": false},
  {"name": "old/brew", "official": false},
  {"name": "homebrew/old", "official": true}
]`

func TestParseTaps(t *testing.T) {
	got, err := parseTaps(tapInfoJSON)
	if err != nil {
		t.Fatal(err)
	}
	want := []struct {
		name  string
		trust TapTrust
	}{
		{"dakilloth/mead", TapTrusted},
		{"hashicorp/tap", TapUntrusted},
		{"homebrew/cask", TapUntrusted}, // official name on someone else's remote
		{"homebrew/core", TapOfficial},
		{"homebrew/old", TapOfficial},
		{"old/brew", TapTrustUnknown},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d taps, want %d", len(got), len(want))
	}
	for i, w := range want {
		if got[i].Name != w.name || got[i].Trust != w.trust {
			t.Errorf("tap %d = %s %q, want %s %q", i, got[i].Name, got[i].Trust, w.name, w.trust)
		}
	}
	h := got[1]
	if h.FormulaCount != 2 || h.CaskCount != 1 || h.LastCommit != "2 weeks ago" || !strings.Contains(h.Remote, "hashicorp") {
		t.Errorf("details not read: %+v", h)
	}
}

func TestParseTapsEmptyAndInvalid(t *testing.T) {
	got, err := parseTaps("[]")
	if err != nil || got == nil || len(got) != 0 {
		t.Errorf("parseTaps([]) = %v, %v; want an empty list", got, err)
	}
	if _, err := parseTaps("nope"); err == nil {
		t.Error("want an error for bad output")
	}
}

// fakeBrewScript makes brew resolve to a shell script for one test.
func fakeBrewScript(t *testing.T, body string) {
	t.Helper()
	script := filepath.Join(t.TempDir(), "brew")
	if err := os.WriteFile(script, []byte("#!/bin/sh\n"+body), 0o755); err != nil {
		t.Fatal(err)
	}
	orig := lookPath
	resetBrewPathCache()
	lookPath = func(string) (string, error) { return script, nil }
	t.Cleanup(func() {
		lookPath = orig
		resetBrewPathCache()
	})
}

// Without HOMEBREW_NO_GITHUB_API, tap-info asks GitHub about every tap and
// can hang, leaving the Taps view loading for good.
func TestTapsDoesNotCallGitHub(t *testing.T) {
	fakeBrewScript(t, `[ "$HOMEBREW_NO_GITHUB_API" = 1 ] || { echo "would call GitHub" >&2; exit 1; }
[ "$*" = "tap-info --json --installed" ] || { echo "wrong args: $*" >&2; exit 1; }
echo '[{"name": "a/b", "trusted": false}]'
`)
	got, err := Taps(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].Trust != TapUntrusted {
		t.Errorf("Taps() = %+v", got)
	}
}

func TestTapsReportsBrewError(t *testing.T) {
	fakeBrewScript(t, "echo 'Error: broken' >&2; exit 1\n")
	if _, err := Taps(context.Background()); err == nil || !strings.Contains(err.Error(), "broken") {
		t.Errorf("err = %v, want brew's message", err)
	}
}

// Homebrew 6.0 to 7.0.18 lists the official taps even when they aren't
// tapped, and exits 1 although the JSON is complete.
func TestTapsOnHomebrewBefore7019(t *testing.T) {
	fakeBrewScript(t, `echo '[{"name": "a/b", "installed": true, "trusted": false}, {"name": "homebrew/core", "installed": false, "official": true, "trusted": true}]'
echo 'Error: No available tap homebrew/core' >&2
exit 1
`)
	got, err := Taps(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].Name != "a/b" || got[0].Trust != TapUntrusted {
		t.Errorf("Taps() = %+v, want only a/b", got)
	}
}
