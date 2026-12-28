package setupcheck

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

const installScript = `/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"`

// untarCommands is Homebrew's documented way to put it anywhere you can write
// ("Untar anywhere" on docs.brew.sh/Installation), which needs no administrator.
func untarCommands() []Command {
	const dir = `"$HOME/homebrew"`
	return []Command{
		{Kind: "untar", Text: "mkdir -p " + dir + " && curl -L https://github.com/Homebrew/brew/tarball/main | tar xz --strip-components 1 -C " + dir},
	}
}

func isFile(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

// findBrews lists every brew there is: the usual places, then the PATH. Each
// prefix is listed once.
func findBrews(in Inputs, path []string) []string {
	found := []string{}
	seen := map[string]bool{}
	add := func(p string) {
		if !isFile(p) || seen[prefixOf(p)] {
			return
		}
		seen[prefixOf(p)] = true
		found = append(found, p)
	}
	for _, p := range in.Candidates {
		add(p)
	}
	for _, d := range path {
		add(filepath.Join(d, "brew"))
	}
	return found
}

func checkBrew(in Inputs) Check {
	c := Check{ID: CheckBrew, Status: StatusOK, Items: []string{}, Shadows: []Shadow{}, Commands: []Command{}}
	if in.BrewPath != "" {
		c.Items = []string{in.BrewPath}
		return c
	}
	c.Status = StatusProblem
	c.Commands = append(c.Commands, Command{Kind: "install", Text: installScript})
	if !isAdmin(in) {
		c.Reason = "noAdmin"
		c.Commands = untarCommands()
	}
	return c
}

func isAdmin(in Inputs) bool {
	if in.GOOS != "darwin" {
		return true
	}
	return slices.Contains(in.Groups, "admin")
}

func checkAdmin(in Inputs) Check {
	c := Check{ID: CheckAdmin, Status: StatusOK, Items: []string{in.User}, Shadows: []Shadow{}, Commands: []Command{}}
	if isAdmin(in) {
		return c
	}
	c.Status = StatusWarning
	if in.CaskAppDir == "" {
		c.Reason = "noAppDir"
		c.Commands = append(c.Commands, Command{Kind: "appdir", Text: `mkdir -p "$HOME/Applications"`})
	}
	return c
}

// brewDirs are the folders in a prefix that Homebrew writes to.
var brewDirs = []string{"", "Cellar", "Caskroom", "bin", "etc", "lib", "opt", "share", "var/homebrew", "var/log"}

func checkOwnership(in Inputs, prefix string) Check {
	c := Check{ID: CheckOwnership, Status: StatusOK, Items: []string{}, Shadows: []Shadow{}, Commands: []Command{}}
	if prefix == "" {
		c.Status = StatusSkipped
		return c
	}
	for _, d := range brewDirs {
		// /usr/local itself belongs to root on an Intel Mac, by design.
		if d == "" && prefix == "/usr/local" {
			continue
		}
		p := filepath.Join(prefix, d)
		st, err := os.Stat(p)
		if err != nil || !st.IsDir() {
			continue
		}
		if !writableBy(st, in.UID, in.GIDs) {
			c.Items = append(c.Items, p)
		}
	}
	if len(c.Items) == 0 {
		return c
	}
	c.Status = StatusProblem
	if !isAdmin(in) {
		// It can't run sudo, but an administrator can run this for it.
		c.Reason = "noAdmin"
	}
	c.Commands = append(c.Commands, Command{Kind: "chown", Text: fmt.Sprintf("sudo chown -R %s %s", in.User, shellQuote(prefix))})
	return c
}

func checkPrefix(in Inputs, prefix string) Check {
	c := Check{ID: CheckPrefix, Status: StatusOK, Items: []string{}, Shadows: []Shadow{}, Commands: []Command{}}
	if prefix == "" {
		c.Status = StatusSkipped
		return c
	}
	c.Items = []string{prefix}
	std := StandardPrefix(in.GOOS, in.Arch)
	if prefix == std {
		return c
	}
	c.Status = StatusWarning
	c.Items = []string{prefix, std}
	if in.GOOS == "darwin" && in.Arch == "arm64" && prefix == "/usr/local" {
		c.Reason = "intelOnApple"
	}
	return c
}

func checkBrews(in Inputs, prefix string, path []string) Check {
	c := Check{ID: CheckBrews, Status: StatusOK, Items: []string{}, Shadows: []Shadow{}, Commands: []Command{}}
	brews := findBrews(in, path)
	if len(brews) < 2 {
		return c
	}
	c.Status = StatusWarning
	c.Items = brews
	for _, d := range path {
		if p := filepath.Join(d, "brew"); isFile(p) {
			if prefix != "" && prefixOf(p) != prefix {
				c.Reason = "differs"
			}
			c.Commands = append(c.Commands, Command{Kind: "whichBrew", Text: "which -a brew"})
			break
		}
	}
	if len(c.Commands) == 0 {
		c.Commands = append(c.Commands, Command{Kind: "whichBrew", Text: "which -a brew"})
	}
	// An Intel Homebrew next to a native one is the usual leftover of a Mac
	// carried over from an Intel one, and mead can help move it.
	if in.GOOS == "darwin" && in.Arch == "arm64" {
		intel := in.IntelPrefix
		if intel == "" {
			intel = "/usr/local"
		}
		for _, b := range brews {
			if prefixOf(b) == intel {
				c.Reason = "intelAndArm"
			}
		}
	}
	return c
}

func checkCasks(in Inputs) Check {
	c := Check{ID: CheckCasks, Status: StatusOK, Items: []string{}, Shadows: []Shadow{}, Commands: []Command{}}
	for _, k := range in.Casks {
		if k.Pkg {
			c.Items = append(c.Items, k.Name)
		}
	}
	if len(c.Items) == 0 {
		return c
	}
	slices.Sort(c.Items)
	c.Status = StatusInfo
	if !isAdmin(in) {
		c.Status = StatusWarning
		c.Reason = "noAdmin"
	}
	c.Commands = append(c.Commands, Command{Kind: "upgradeCasks", Text: "brew upgrade --cask " + strings.Join(c.Items, " ")})
	return c
}

// shellQuote quotes a path for pasting into a shell.
func shellQuote(s string) string {
	if !strings.ContainsAny(s, " \t'\"$`\\!*?&;|<>()[]{}#~") {
		return s
	}
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}
