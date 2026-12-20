package brew

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// versionPattern is what an older version the user types may look like, such
// as 1.7 or 2.4.1_1.
var versionPattern = regexp.MustCompile(`^[0-9A-Za-z][0-9A-Za-z._-]*$`)

// VersionInstallArgs is the `brew version-install` command for an older
// version of a formula. Homebrew copies that version from homebrew/core's
// history into the user's own tap, then builds it from source.
func VersionInstallArgs(name, version string) ([]string, error) {
	if err := ValidName(name); err != nil {
		return nil, err
	}
	if strings.Contains(name, "@") {
		return nil, errors.New("choose the formula without a version, such as node")
	}
	if !versionPattern.MatchString(version) || strings.Contains(version, "..") {
		return nil, errors.New("that doesn't look like a version, such as 1.7")
	}
	return []string{"version-install", name, version}, nil
}

// CoreTapArgs fetches homebrew/core's history, which version-install needs.
// Homebrew asks for --force because mead and most people use its API instead.
var CoreTapArgs = []string{"tap", "--force", "homebrew/core"}

// CoreUntapArgs removes it again. With the API, that uninstalls nothing.
var CoreUntapArgs = []string{"untap", "homebrew/core"}

// coreTapPath is where homebrew/core lives inside Homebrew's repository.
func coreTapPath(repository string) string {
	return filepath.Join(repository, "Library", "Taps", "homebrew", "homebrew-core")
}

// CoreTapped reports whether homebrew/core's history is already on this Mac.
func CoreTapped(ctx context.Context) (bool, error) {
	repo, err := RunBrew(ctx, "--repository")
	if err != nil {
		return false, err
	}
	info, err := os.Stat(coreTapPath(strings.TrimSpace(repo)))
	return err == nil && info.IsDir(), nil
}
