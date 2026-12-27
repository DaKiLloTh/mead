package brew

import (
	"context"
	"strings"
)

// ParseListVersions reads `brew list --versions <name>`, which prints the
// name followed by every installed version, such as "node 24.1.0 25.0.0".
// It returns the versions in the order Homebrew printed them.
func ParseListVersions(out string) []string {
	fields := strings.Fields(out)
	if len(fields) < 2 {
		return nil
	}
	return fields[1:]
}

// InstalledVersion is the version of a formula that is installed now: the last
// one Homebrew lists. It is empty if the formula isn't installed.
func InstalledVersion(ctx context.Context, name string) (string, error) {
	if err := ValidName(name); err != nil {
		return "", err
	}
	out, err := RunBrew(ctx, "list", "--formula", "--versions", name)
	if err != nil {
		return "", err
	}
	versions := ParseListVersions(out)
	if len(versions) == 0 {
		return "", nil
	}
	return versions[len(versions)-1], nil
}
