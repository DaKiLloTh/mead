package brew

import (
	"context"
	"os/exec"
	"regexp"
	"strings"
	"time"

	"mead/internal/procgroup"
)

// BrokenPackage is an installed formula that can't find a library it was
// built against, usually because an upgrade replaced it. Reinstalling fixes it.
type BrokenPackage struct {
	Name string `json:"name"`
	// Missing lists the missing libraries and broken dependencies.
	Missing []string `json:"missing"`
}

// runLinkage runs `brew linkage --test` and returns everything it printed. It
// exits with an error when it finds a problem, which the output already says.
var runLinkage = func(ctx context.Context, names []string) (string, error) {
	path, err := ResolveBrewPath()
	if err != nil {
		return "", err
	}
	cmd := exec.CommandContext(ctx, path, append([]string{"linkage", "--test"}, names...)...)
	cmd.Env = Env()
	procgroup.Bound(cmd, time.Second)
	out, err := cmd.CombinedOutput()
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if _, failed := err.(*exec.ExitError); failed {
		err = nil
	}
	return string(out), err
}

// BrokenPackages checks the named formulae, or every installed one, for
// missing libraries.
func BrokenPackages(ctx context.Context, names []string) ([]BrokenPackage, error) {
	for _, name := range names {
		if err := ValidName(name); err != nil {
			return nil, err
		}
	}
	out, err := runLinkage(ctx, names)
	if err != nil {
		return nil, err
	}
	only := ""
	if len(names) == 1 {
		only = names[0] // brew only names the formula when it checks more than one
	}
	return parseLinkage(out, only), nil
}

var checkingLine = regexp.MustCompile(`^==> Checking (\S+) linkage$`)

// brokenSections are the parts of `brew linkage --test` that stop a package
// working. The others are about how a formula was packaged.
var brokenSections = map[string]bool{"Missing libraries:": true, "Broken dependencies:": true}

func parseLinkage(out, only string) []BrokenPackage {
	broken := []BrokenPackage{}
	name, inBroken := only, false
	for _, line := range strings.Split(out, "\n") {
		if m := checkingLine.FindStringSubmatch(line); m != nil {
			name, inBroken = m[1], false
			continue
		}
		if !strings.HasPrefix(line, " ") {
			inBroken = brokenSections[strings.TrimSpace(line)]
			continue
		}
		item := strings.TrimSpace(line)
		if !inBroken || item == "" || name == "" {
			continue
		}
		if n := len(broken); n > 0 && broken[n-1].Name == name {
			broken[n-1].Missing = append(broken[n-1].Missing, item)
		} else {
			broken = append(broken, BrokenPackage{Name: name, Missing: []string{item}})
		}
	}
	return broken
}
