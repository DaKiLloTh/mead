package trytool

import (
	"context"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// FormulaCommand is one program an installed formula put in its bin or sbin.
type FormulaCommand struct {
	Name string `json:"name"`
	// Path is where it is in the formula's own folder, which works even
	// when the formula isn't linked.
	Path string `json:"path"`
	// OnPath is set when typing just the name runs this one, because
	// Homebrew linked it into its own bin.
	OnPath bool `json:"onPath"`
	// Line is what to type in Terminal: the name when it is on the PATH, else
	// the quoted full path.
	Line string `json:"line"`
}

// FormulaCommands is what an installed formula lets you type.
type FormulaCommands struct {
	Installed bool             `json:"installed"`
	Commands  []FormulaCommand `json:"commands"`
	// KegOnly is set when none of the commands are on the PATH.
	KegOnly bool `json:"kegOnly"`
	// IsService is set by the caller when the formula runs as a service, which
	// is started from Services and not from a command.
	IsService bool `json:"isService"`
}

// brewPrefix is Homebrew's own prefix, or "" when brew doesn't say.
func (r *Runner) brewPrefix(ctx context.Context, brewPath string) string {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, brewPath, "--prefix")
	cmd.Env = r.Env()
	out, err := cmd.Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}

// FormulaCommands lists the programs of an installed formula, from the bin
// and sbin folders brew --prefix names. It only reads, and never runs any.
func (r *Runner) FormulaCommands(ctx context.Context, formula string) FormulaCommands {
	out := FormulaCommands{Commands: []FormulaCommand{}}
	brewPath, err := r.BrewPath()
	if err != nil || !r.isInstalled(ctx, brewPath, formula) {
		return out
	}
	out.Installed = true
	keg := r.prefix(ctx, brewPath, formula)
	if keg == "" {
		return out
	}
	return commandsIn(keg, r.brewPrefix(ctx, brewPath))
}

// commandsIn reads a formula's folder. linkRoot is Homebrew's prefix, whose
// bin and sbin hold the links that put a command on the PATH.
func commandsIn(keg, linkRoot string) FormulaCommands {
	out := FormulaCommands{Installed: true, Commands: []FormulaCommand{}}
	seen := map[string]bool{}
	for _, dir := range []string{"bin", "sbin"} {
		for _, name := range executablesIn(filepath.Join(keg, dir)) {
			if seen[name] {
				continue
			}
			seen[name] = true
			path := filepath.Join(keg, dir, name)
			c := FormulaCommand{Name: name, Path: path, OnPath: linkedTo(filepath.Join(linkRoot, dir, name), path, linkRoot)}
			c.Line = name
			if !c.OnPath {
				c.Line = Quote([]string{path})
			}
			out.Commands = append(out.Commands, c)
		}
	}
	sort.Slice(out.Commands, func(i, j int) bool { return out.Commands[i].Name < out.Commands[j].Name })
	out.KegOnly = len(out.Commands) > 0
	for _, c := range out.Commands {
		if c.OnPath {
			out.KegOnly = false
		}
	}
	return out
}

// linkedTo says whether link is a link that leads to target.
func linkedTo(link, target, linkRoot string) bool {
	if linkRoot == "" {
		return false
	}
	got, err := filepath.EvalSymlinks(link)
	if err != nil {
		return false
	}
	want, err := filepath.EvalSymlinks(target)
	if err != nil {
		return false
	}
	return got == want
}

// FormulaCommandLine is the line to type for one of an installed formula's
// commands, or "" when the formula doesn't provide it. The Terminal button
// takes a command name and gets its line from here, so nothing but a
// program the formula installed can be typed.
func (r *Runner) FormulaCommandLine(ctx context.Context, formula, command string) string {
	for _, c := range r.FormulaCommands(ctx, formula).Commands {
		if c.Name == command {
			return c.Line
		}
	}
	return ""
}
