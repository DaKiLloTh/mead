package mcpserver

import (
	"fmt"
	"path"
	"regexp"
	"slices"
	"strings"

	"mead/internal/brew"
	"mead/internal/store"
)

// BrewfileCheck is what a Brewfile has that this Mac doesn't.
type BrewfileCheck struct {
	// Missing can go straight to install, up to 10 at a time.
	Missing []PackageRef `json:"missing"`
	// MissingTaps are taps the Brewfile adds. Installing a package from one
	// adds it, if the user allows packages from other taps.
	MissingTaps []string `json:"missingTaps,omitempty"`
	Installed   int      `json:"installed"`
	// Skipped is lines mead can't install, such as mas apps and VS Code
	// extensions.
	Skipped []string `json:"skipped,omitempty"`
}

var brewfileLine = regexp.MustCompile(`^\s*(tap|brew|cask|mas|vscode|whalebrew|go|cargo|uv|flatpak)\s+["']([^"']+)["']`)

const maxBrewfile = 200_000

// checkBrewfile compares a Brewfile's lines with what's installed and tapped.
func checkBrewfile(text string, pkgs []brew.BrewPackage, taps []string) (*BrewfileCheck, error) {
	if len(text) > maxBrewfile {
		return nil, fmt.Errorf("that Brewfile is over %d characters", maxBrewfile)
	}
	have := map[string]bool{}
	for _, p := range pkgs {
		for _, name := range []string{p.Name, p.FullName} {
			if name != "" {
				have[key(name, p.IsCask)] = true
			}
		}
	}
	tapped := map[string]bool{}
	for _, t := range taps {
		tapped[strings.ToLower(t)] = true
	}
	c := &BrewfileCheck{Missing: []PackageRef{}}
	found := false
	for line := range strings.SplitSeq(text, "\n") {
		m := brewfileLine.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		found = true
		kind, name := m[1], strings.TrimSpace(m[2])
		switch kind {
		case "tap":
			if !tapped[strings.ToLower(name)] && !slices.Contains(c.MissingTaps, name) {
				c.MissingTaps = append(c.MissingTaps, name)
			}
		case "brew", "cask":
			cask := kind == "cask"
			if have[key(name, cask)] || have[key(path.Base(name), cask)] {
				c.Installed++
			} else if ref := (PackageRef{Name: name, Cask: cask}); !slices.Contains(c.Missing, ref) {
				c.Missing = append(c.Missing, ref)
			}
		default:
			c.Skipped = append(c.Skipped, strings.TrimSpace(line))
		}
	}
	if !found {
		return nil, fmt.Errorf("that doesn't look like a Brewfile: give its text, with lines such as brew \"wget\"")
	}
	return c, nil
}

func key(name string, cask bool) string { return store.PkgKey(strings.ToLower(name), cask) }

// makeBrewfile writes a Brewfile of what the user installed themselves,
// leaving out dependencies, or only what has tag if one is given.
func makeBrewfile(pkgs []brew.BrewPackage, data store.UserData, tag string) string {
	tag = strings.ToLower(strings.TrimSpace(tag))
	var taps, formulae, casks []string
	for _, p := range pkgs {
		if !p.IsCask && !p.InstalledOnRequest {
			continue
		}
		if tag != "" && !slices.ContainsFunc(data.Tags[store.PkgKey(p.Name, p.IsCask)], func(t string) bool { return strings.ToLower(t) == tag }) {
			continue
		}
		name := p.Name
		if p.Tap != "" && p.Tap != "homebrew/core" && p.Tap != "homebrew/cask" {
			name = p.Tap + "/" + p.Name
			if !slices.Contains(taps, p.Tap) {
				taps = append(taps, p.Tap)
			}
		}
		if p.IsCask {
			casks = append(casks, name)
		} else {
			formulae = append(formulae, name)
		}
	}
	var b strings.Builder
	for _, group := range []struct {
		kind  string
		names []string
	}{{"tap", taps}, {"brew", formulae}, {"cask", casks}} {
		slices.Sort(group.names)
		for _, n := range group.names {
			fmt.Fprintf(&b, "%s %q\n", group.kind, n)
		}
	}
	return b.String()
}
