package brew

import (
	"errors"
	"os"
	"slices"
	"strings"
	"testing"
)

// fakeLookPath returns a lookPath stand-in that only "finds" the given
// names, recording every name it's asked to check (in order) into *checked.
func fakeLookPath(checked *[]string, found ...string) func(string) (string, error) {
	foundSet := make(map[string]bool, len(found))
	for _, f := range found {
		foundSet[f] = true
	}
	return func(name string) (string, error) {
		*checked = append(*checked, name)
		if foundSet[name] {
			return name, nil
		}
		return "", errors.New("not found")
	}
}

// withFakeLookPath swaps the package's lookPath for the duration of fn,
// restoring the real exec.LookPath afterwards regardless of how fn exits.
func withFakeLookPath(t *testing.T, fake func(string) (string, error), fn func()) {
	t.Helper()
	orig := lookPath
	lookPath = fake
	defer func() { lookPath = orig }()
	fn()
}

// These exercise ResolveMasPath's actual priority-order/fallback logic
// against a controlled fake filesystem, not just the contents of
// masPathCandidates() -- this is the property that silently broke for
// months: mas had no candidate list at all, so a GUI-launched (Finder/Dock)
// mead, whose restricted default PATH doesn't include Homebrew's bin
// directory, reported a genuinely-installed mas as missing. Testing only
// the candidate list's contents wouldn't have caught a mistake in *how*
// they're checked (wrong order, an early return that skips the loop,
// checking the wrong variable, etc.) -- these tests would.

func TestResolveMasPathChecksWellKnownPathFirst(t *testing.T) {
	var checked []string
	withFakeLookPath(t, fakeLookPath(&checked, "/opt/homebrew/bin/mas"), func() {
		got, err := ResolveMasPath()
		if err != nil {
			t.Fatalf("ResolveMasPath() error = %v, want nil", err)
		}
		if got != "/opt/homebrew/bin/mas" {
			t.Errorf("ResolveMasPath() = %q, want %q", got, "/opt/homebrew/bin/mas")
		}
	})
	if len(checked) == 0 || checked[0] != "/opt/homebrew/bin/mas" {
		t.Errorf("checked = %v, want /opt/homebrew/bin/mas checked first", checked)
	}
	// A bare PATH lookup for "mas" must never even run once a well-known
	// path candidate already succeeded -- this is what actually catches a
	// regression to the old bare-LookPath-only behavior, since that old
	// code would also "work" whenever PATH happens to be rich enough
	// (every dev-mode test this bug hid behind).
	if slices.Contains(checked, "mas") {
		t.Errorf("checked = %v, want it to stop before falling back to a bare PATH lookup", checked)
	}
}

func TestResolveMasPathFallsBackToPathWhenNotAtWellKnownLocations(t *testing.T) {
	var checked []string
	withFakeLookPath(t, fakeLookPath(&checked, "mas"), func() {
		got, err := ResolveMasPath()
		if err != nil {
			t.Fatalf("ResolveMasPath() error = %v, want nil", err)
		}
		if got != "mas" {
			t.Errorf("ResolveMasPath() = %q, want %q", got, "mas")
		}
	})
	if checked[len(checked)-1] != "mas" {
		t.Errorf("checked = %v, want the bare \"mas\" PATH lookup to be tried last", checked)
	}
}

func TestResolveMasPathErrorsWhenNotFoundAnywhere(t *testing.T) {
	withFakeLookPath(t, fakeLookPath(new([]string)), func() {
		_, err := ResolveMasPath()
		if err == nil {
			t.Fatal("ResolveMasPath() error = nil, want an error since mas isn't found anywhere")
		}
		if !strings.Contains(err.Error(), "mas") {
			t.Errorf("ResolveMasPath() error = %q, want it to mention mas", err.Error())
		}
	})
}

// Same coverage for ResolveBrewPath, which has had this well-known-paths-
// first shape since before mas support existed but was never itself
// directly tested at this level either. sync.Once means the result is
// cached after the first real call in this process, so these reset that
// cache before and after to stay isolated from each other and from every
// other test in this package that might call ResolveBrewPath for real.

func resetBrewPathCache() {
	brewPath = ""
}

func TestResolveBrewPathChecksWellKnownPathsFirst(t *testing.T) {
	resetBrewPathCache()
	defer resetBrewPathCache()

	var checked []string
	withFakeLookPath(t, fakeLookPath(&checked, "/usr/local/bin/brew"), func() {
		got, err := ResolveBrewPath()
		if err != nil {
			t.Fatalf("ResolveBrewPath() error = %v, want nil", err)
		}
		if got != "/usr/local/bin/brew" {
			t.Errorf("ResolveBrewPath() = %q, want %q", got, "/usr/local/bin/brew")
		}
	})
	if slices.Contains(checked, "brew") {
		t.Errorf("checked = %v, want it to stop before falling back to a bare PATH lookup", checked)
	}
}

func TestResolveBrewPathErrorsWhenNotFoundAnywhere(t *testing.T) {
	resetBrewPathCache()
	defer resetBrewPathCache()

	withFakeLookPath(t, fakeLookPath(new([]string)), func() {
		_, err := ResolveBrewPath()
		if err == nil {
			t.Fatal("ResolveBrewPath() error = nil, want an error since brew isn't found anywhere")
		}
		if !strings.Contains(err.Error(), "brew") {
			t.Errorf("ResolveBrewPath() error = %q, want it to mention brew", err.Error())
		}
	})
}

// A failed lookup is not remembered: a user who installs Homebrew while mead
// is open gets it found on the next call.
func TestResolveBrewPathRetriesAfterAFailure(t *testing.T) {
	resetBrewPathCache()
	defer resetBrewPathCache()
	withFakeLookPath(t, func(string) (string, error) { return "", errors.New("nope") }, func() {
		if _, err := ResolveBrewPath(); err == nil {
			t.Fatal("expected an error before Homebrew exists")
		}
	})
	var checked []string
	withFakeLookPath(t, fakeLookPath(&checked, "/opt/homebrew/bin/brew"), func() {
		got, err := ResolveBrewPath()
		if err != nil || got != "/opt/homebrew/bin/brew" {
			t.Errorf("after Homebrew appeared: %q, %v", got, err)
		}
	})
	// A success is kept without looking again.
	withFakeLookPath(t, func(string) (string, error) { return "", errors.New("gone") }, func() {
		if got, err := ResolveBrewPath(); err != nil || got != "/opt/homebrew/bin/brew" {
			t.Errorf("cached: %q, %v", got, err)
		}
	})
}

func TestBrewCandidatesIncludeTheHomePrefixes(t *testing.T) {
	got := BrewCandidates("/Users/me")
	for _, want := range []string{"/opt/homebrew/bin/brew", "/usr/local/bin/brew", "/Users/me/homebrew/bin/brew", "/Users/me/.homebrew/bin/brew"} {
		if !slices.Contains(got, want) {
			t.Errorf("BrewCandidates = %v, missing %s", got, want)
		}
	}
	if i, j := slices.Index(got, "/usr/local/bin/brew"), slices.Index(got, "/Users/me/homebrew/bin/brew"); i > j {
		t.Errorf("the standard prefixes must come before the home ones: %v", got)
	}
	if len(BrewCandidates("")) != 3 {
		t.Errorf("no home, no home candidates: %v", BrewCandidates(""))
	}
}

func TestResolveBrewPathFindsABrewInTheHomeFolder(t *testing.T) {
	resetBrewPathCache()
	defer resetBrewPathCache()
	home, _ := os.UserHomeDir()
	want := home + "/homebrew/bin/brew"
	withFakeLookPath(t, fakeLookPath(new([]string), want), func() {
		got, err := ResolveBrewPath()
		if err != nil || got != want {
			t.Errorf("ResolveBrewPath() = %q, %v, want %q", got, err, want)
		}
	})
}
