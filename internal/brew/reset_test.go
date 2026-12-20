package brew

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
)

// runGit runs git without the user's own settings.
func runGit(t *testing.T, dir string, args ...string) {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com"}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
}

func writeFile(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

// cloneRepo makes a clone with one commit, level with where it came from.
func cloneRepo(t *testing.T, path string) {
	t.Helper()
	origin := t.TempDir()
	runGit(t, origin, "init", "-q", "-b", "main")
	writeFile(t, filepath.Join(origin, "README"), "hello")
	runGit(t, origin, "add", "-A")
	runGit(t, origin, "commit", "-qm", "first")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	runGit(t, origin, "clone", "-q", origin, path)
}

func TestHasLocalWork(t *testing.T) {
	for name, tc := range map[string]struct {
		change func(t *testing.T, repo string)
		want   bool
	}{
		"nothing":         {func(*testing.T, string) {}, false},
		"edited file":     {func(t *testing.T, r string) { writeFile(t, filepath.Join(r, "README"), "mine") }, true},
		"new file":        {func(t *testing.T, r string) { writeFile(t, filepath.Join(r, "mine.rb"), "mine") }, true},
		"unpushed commit": {func(t *testing.T, r string) { runGit(t, r, "commit", "-q", "--allow-empty", "-m", "mine") }, true},
		"commit on a branch that isn't checked out": {func(t *testing.T, r string) {
			runGit(t, r, "checkout", "-q", "-b", "mine")
			runGit(t, r, "commit", "-q", "--allow-empty", "-m", "mine")
			runGit(t, r, "checkout", "-q", "main")
		}, true},
		"commit with no branch": {func(t *testing.T, r string) {
			runGit(t, r, "checkout", "-q", "--detach")
			runGit(t, r, "commit", "-q", "--allow-empty", "-m", "mine")
		}, true},
		"broken repository": {func(t *testing.T, r string) {
			if err := os.Remove(filepath.Join(r, ".git", "HEAD")); err != nil {
				t.Fatal(err)
			}
		}, true},
	} {
		t.Run(name, func(t *testing.T) {
			repo := filepath.Join(t.TempDir(), "repo")
			cloneRepo(t, repo)
			tc.change(t, repo)
			if got := hasLocalWork(context.Background(), repo); got != tc.want {
				t.Errorf("got %v, want %v", got, tc.want)
			}
		})
	}
}

func TestResetTargets(t *testing.T) {
	root := t.TempDir()
	cloneRepo(t, root)
	runGit(t, root, "config", "core.excludesFile", filepath.Join(root, ".git", "ignored"))
	writeFile(t, filepath.Join(root, ".git", "ignored"), "Library\n")
	taps := filepath.Join(root, "Library", "Taps")
	cloneRepo(t, filepath.Join(taps, "acme", "homebrew-tools"))
	cloneRepo(t, filepath.Join(taps, "me", "homebrew-tools"))
	writeFile(t, filepath.Join(taps, "me", "homebrew-tools", "mine.rb"), "mine")
	noOrigin := filepath.Join(taps, "me", "homebrew-local")
	writeFile(t, filepath.Join(noOrigin, "a"), "a")
	runGit(t, noOrigin, "init", "-q")

	fakeBrewScript(t, `[ "$1" = --repository ] && echo "`+root+`"`)
	got, err := ResetTargets(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	want := []ResetTarget{
		{Name: HomebrewRepoName, path: root},
		{Name: "acme/tools", path: filepath.Join(taps, "acme", "homebrew-tools")},
		{Name: "me/tools", path: filepath.Join(taps, "me", "homebrew-tools"), HasChanges: true},
	}
	if !slices.Equal(got, want) {
		t.Errorf("got %+v\nwant %+v", got, want)
	}
}

func TestResetTargetsWithoutHomebrew(t *testing.T) {
	fakeBrewScript(t, "echo nowhere\n")
	if _, err := ResetTargets(context.Background()); err == nil {
		t.Error("want an error for a folder that isn't one")
	}
	fakeBrewScript(t, "exit 1\n")
	if _, err := ResetTargets(context.Background()); err == nil {
		t.Error("want brew's error")
	}
}

func TestResetArgs(t *testing.T) {
	targets := []ResetTarget{{Name: HomebrewRepoName, path: "/brew"}, {Name: "me/tools", path: "/tools", HasChanges: true}}
	got, err := ResetArgs(targets, []string{HomebrewRepoName}, false)
	if err != nil || !slices.Equal(got, []string{"update-reset", "/brew"}) {
		t.Errorf("got %q, %v", got, err)
	}
	both := []string{HomebrewRepoName, "me/tools"}
	if got, err := ResetArgs(targets, both, false); !errors.Is(err, ErrWouldLoseWork) || got != nil {
		t.Errorf("got %q, %v, want a refusal", got, err)
	}
	if got, err := ResetArgs(targets, both, true); err != nil || !slices.Equal(got, []string{"update-reset", "/brew", "/tools"}) {
		t.Errorf("got %q, %v", got, err)
	}
	for _, names := range [][]string{nil, {"other/tap"}, {"--help"}} {
		if got, err := ResetArgs(targets, names, true); err == nil {
			t.Errorf("%q: got %q, want an error", names, got)
		}
	}
}

func TestFormulaWithSetup(t *testing.T) {
	for name, tc := range map[string]struct {
		formula map[string]any
		want    bool
	}{
		"neither":  {map[string]any{"post_install_defined": false, "post_install_steps": []any{}}, false},
		"a method": {map[string]any{"post_install_defined": true}, true},
		"steps":    {map[string]any{"post_install_steps": []any{map[string]any{"type": "mkdir_p"}}}, true},
	} {
		if got := formulaToPackage(tc.formula).HasSetup; got != tc.want {
			t.Errorf("%s: got %v", name, got)
		}
	}
}
