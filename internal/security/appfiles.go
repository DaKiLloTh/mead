package security

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"mead/internal/brew"
	"mead/internal/dryrun"
	"mead/internal/procgroup"
)

// AppFile is a file or folder an app keeps outside its own bundle, such as its
// settings, caches and support files.
type AppFile struct {
	Path      string `json:"path"`
	SizeBytes int64  `json:"sizeBytes"`
	SizeHuman string `json:"sizeHuman"`
	// NeedsAdmin is true for one outside your home folder, which mead leaves for
	// you to remove in Finder.
	NeedsAdmin bool `json:"needsAdmin"`
}

// runGenerateZap runs `brew generate-zap`, which scans the Mac for the files
// that belong to a cask's app.
var runGenerateZap = func(ctx context.Context, cask string) (string, error) {
	path, err := brew.ResolveBrewPath()
	if err != nil {
		return "", err
	}
	cmd := exec.CommandContext(ctx, path, "generate-zap", cask)
	cmd.Env = brew.Env()
	procgroup.Bound(cmd, time.Second)
	out, err := cmd.Output()
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		if msg := strings.TrimSpace(strings.TrimPrefix(string(exit.Stderr), "Error: ")); msg != "" {
			return "", errors.New(msg)
		}
	}
	return string(out), err
}

var (
	zapKey    = regexp.MustCompile(`\b(trash|delete|rmdir):`)
	zapQuoted = regexp.MustCompile(`"([^"]+)"`)
)

// parseZap reads the trash and delete paths from a zap stanza. Its rmdir
// paths are folders that are only removed once they're empty, so they're left
// out.
func parseZap(stanza string) (trash, del []string) {
	key := ""
	for _, line := range strings.Split(stanza, "\n") {
		if m := zapKey.FindStringSubmatch(line); m != nil {
			key = m[1]
		}
		for _, q := range zapQuoted.FindAllStringSubmatch(line, -1) {
			switch key {
			case "trash":
				trash = append(trash, q[1])
			case "delete":
				del = append(del, q[1])
			}
		}
	}
	return trash, del
}

// expand turns a zap path, which can start with ~ and contain wildcards, into
// the paths that exist.
func expand(path, home string) []string {
	if rest, ok := strings.CutPrefix(path, "~/"); ok {
		path = filepath.Join(home, rest)
	}
	matches, _ := filepath.Glob(path)
	return matches
}

// FindAppFiles lists the files that belong to a cask's app, with their sizes.
func FindAppFiles(ctx context.Context, cask string) ([]AppFile, error) {
	if err := brew.ValidName(cask); err != nil {
		return nil, err
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	out, err := runGenerateZap(ctx, cask)
	if err != nil {
		return nil, err
	}
	trash, del := parseZap(out)
	files := []AppFile{}
	seen := map[string]bool{}
	add := func(paths []string, admin bool) {
		for _, p := range paths {
			for _, path := range expand(p, home) {
				if seen[path] {
					continue
				}
				seen[path] = true
				size, _ := pathSize(path)
				// A "trash" path outside the home folder still needs an administrator.
				files = append(files, AppFile{Path: path, SizeBytes: size, SizeHuman: humanBytes(size), NeedsAdmin: admin || !inHome(path, home)})
			}
		}
	}
	add(trash, false)
	add(del, true)
	slices.SortFunc(files, func(a, b AppFile) int { return strings.Compare(a.Path, b.Path) })
	return files, nil
}

// inHome reports whether path is inside home, and not home itself.
func inHome(path, home string) bool {
	rel, err := filepath.Rel(home, path)
	return err == nil && rel != "." && rel != ".." && !strings.HasPrefix(rel, "../") && !filepath.IsAbs(rel)
}

// moveToTrash is the system's Trash. A field so tests don't touch it.
var moveToTrash = trashItem

// TrashAppFiles moves the chosen files of a cask's app to the Trash. It looks
// for the app's files again and only moves ones it finds, in the home folder,
// so it can't be pointed at anything else.
func TrashAppFiles(ctx context.Context, cask string, paths []string) error {
	files, err := FindAppFiles(ctx, cask)
	if err != nil {
		return err
	}
	allowed := map[string]bool{}
	for _, f := range files {
		if !f.NeedsAdmin {
			allowed[f.Path] = true
		}
	}
	var errs []string
	for _, p := range paths {
		if !allowed[p] {
			errs = append(errs, fmt.Sprintf("%s: not one of %s's files in your home folder", p, cask))
			continue
		}
		if dryrun.Skip("move " + p + " to the Trash") {
			continue
		}
		if err := moveToTrash(p); err != nil {
			errs = append(errs, fmt.Sprintf("%s: %v", p, err))
		}
	}
	if len(errs) > 0 {
		return fmt.Errorf("couldn't move everything to the Trash: %s", strings.Join(errs, "; "))
	}
	return nil
}

// TrashApp moves an app mead found next to a cask's own copy to the Trash, as
// Finder does, so it can be put back. The caller has checked that the path
// is one it found.
func TrashApp(path string) error {
	if dryrun.Skip("move " + path + " to the Trash") {
		return nil
	}
	return moveToTrash(path)
}
