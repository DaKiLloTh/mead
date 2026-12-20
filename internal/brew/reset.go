package brew

import (
	"context"
	"errors"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
)

// HomebrewRepoName is what ResetTarget.Name holds for Homebrew itself. A tap
// can't be called this, as its name always has a slash.
const HomebrewRepoName = "homebrew"

// ResetTarget is a git repository `brew update-reset` can set back to the
// latest version: Homebrew itself, or a tap.
type ResetTarget struct {
	Name string `json:"name"`
	// HasChanges is set when it holds work a reset would delete, or when that
	// couldn't be checked.
	HasChanges bool `json:"hasChanges"`
	path       string
}

// ResetTargets lists Homebrew and every tap that update-reset would reset.
func ResetTargets(ctx context.Context) ([]ResetTarget, error) {
	out, err := RunBrew(ctx, "--repository")
	if err != nil {
		return nil, err
	}
	targets, err := resetTargetsIn(ctx, strings.TrimSpace(out))
	if err != nil {
		return nil, err
	}
	var wg sync.WaitGroup
	for i := range targets {
		wg.Go(func() { targets[i].HasChanges = hasLocalWork(ctx, targets[i].path) })
	}
	wg.Wait()
	return targets, nil
}

func resetTargetsIn(ctx context.Context, repository string) ([]ResetTarget, error) {
	if !filepath.IsAbs(repository) {
		return nil, errors.New("couldn't find Homebrew's own folder")
	}
	taps, err := filepath.Glob(filepath.Join(repository, "Library", "Taps", "*", "*"))
	if err != nil {
		return nil, err
	}
	targets := []ResetTarget{{Name: HomebrewRepoName, path: repository}}
	for _, path := range taps {
		user, repo := filepath.Base(filepath.Dir(path)), filepath.Base(path)
		targets = append(targets, ResetTarget{Name: user + "/" + strings.TrimPrefix(repo, "homebrew-"), path: path})
	}
	// Like update-reset, leave out what has nowhere to fetch from.
	return slices.DeleteFunc(targets, func(t ResetTarget) bool {
		_, err := git(ctx, t.path, "config", "--local", "--get", "remote.origin.url")
		return err != nil
	}), nil
}

// hasLocalWork reports whether a repository has uncommitted files, or commits
// on any local branch that no remote has. update-reset moves a branch as well
// as the files, so a commit can be lost from a branch that isn't checked out.
func hasLocalWork(ctx context.Context, path string) bool {
	status, err := git(ctx, path, "status", "--porcelain")
	if err != nil || status != "" {
		return true
	}
	commits, err := git(ctx, path, "rev-list", "--max-count=1", "HEAD", "--branches", "--not", "--remotes")
	return err != nil || commits != ""
}

func git(ctx context.Context, path string, args ...string) (string, error) {
	// Hooks and fsmonitor can run commands set by the repository.
	args = append([]string{"-C", path, "--no-optional-locks", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"}, args...)
	out, err := exec.CommandContext(ctx, "git", args...).Output()
	return strings.TrimSpace(string(out)), err
}

// ErrWouldLoseWork is returned by ResetArgs when changes would be deleted
// without the user having agreed to it.
var ErrWouldLoseWork = errors.New("there are local changes that a reset would delete")

// ResetArgs resets the named targets. It refuses to touch one with local work
// unless discard is set.
func ResetArgs(targets []ResetTarget, names []string, discard bool) ([]string, error) {
	if len(names) == 0 { // brew would take this to mean everything
		return nil, errors.New("nothing chosen to reset")
	}
	args := []string{"update-reset"}
	for _, name := range names {
		i := slices.IndexFunc(targets, func(t ResetTarget) bool { return t.Name == name })
		if i < 0 {
			return nil, errors.New("no tap called " + name)
		}
		if targets[i].HasChanges && !discard {
			return nil, ErrWouldLoseWork
		}
		args = append(args, targets[i].path)
	}
	return args, nil
}
