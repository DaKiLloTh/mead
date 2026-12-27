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

// InstalledVersions reads the installed version of each named formula with a
// single brew call, keyed by the name brew prints. With no names it reads
// every formula. A formula that isn't installed is left out.
func InstalledVersions(ctx context.Context, names []string) (map[string]string, error) {
	args := []string{"list", "--formula", "--versions"}
	for _, n := range names {
		if err := ValidName(n); err != nil {
			return nil, err
		}
	}
	out, err := RunBrew(ctx, append(args, names...)...)
	if err != nil {
		return nil, err
	}
	return ParseVersionsByName(out), nil
}

// ParseVersionsByName reads `brew list --versions` output, which has a line
// per formula, into its last version by name.
func ParseVersionsByName(out string) map[string]string {
	m := map[string]string{}
	for line := range strings.SplitSeq(out, "\n") {
		if f := strings.Fields(line); len(f) >= 2 {
			m[f[0]] = f[len(f)-1]
		}
	}
	return m
}
