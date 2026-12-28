package setupcheck

import (
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// profileFiles are the files a shell reads to set itself up, relative to home.
// zsh and bash differ in which of them a terminal reads, so all of a shell's
// own are looked at.
func profileFiles(shell string) []string {
	zsh := []string{".zprofile", ".zshrc", ".zshenv", ".zlogin"}
	bash := []string{".bash_profile", ".bash_login", ".profile", ".bashrc"}
	switch filepath.Base(shell) {
	case "zsh":
		return zsh
	case "bash", "sh":
		return bash
	case "fish":
		return []string{".config/fish/config.fish"}
	}
	return append(slices.Clone(zsh), bash...)
}

// profile is what the profile files of a shell say.
type profile struct {
	// Files are those that exist and could be read, with their text.
	Files map[string]string
	// Order is Files' keys in the order they were read.
	Order []string
	// Unreadable are those that exist but couldn't be read.
	Unreadable []string
}

func readProfile(in Inputs) profile {
	p := profile{Files: map[string]string{}}
	if in.Home == "" {
		return p
	}
	for _, name := range profileFiles(in.Shell) {
		full := filepath.Join(in.Home, name)
		b, err := os.ReadFile(full)
		switch {
		case err == nil:
			p.Files[full] = string(b)
			p.Order = append(p.Order, full)
		case !os.IsNotExist(err):
			p.Unreadable = append(p.Unreadable, full)
		}
	}
	if filepath.Base(in.Shell) == "fish" {
		if m, _ := filepath.Glob(filepath.Join(in.Home, ".config/fish/conf.d/*.fish")); len(m) > 0 {
			for _, full := range m {
				if b, err := os.ReadFile(full); err == nil {
					p.Files[full] = string(b)
					p.Order = append(p.Order, full)
				}
			}
		}
	}
	return p
}

var shellenvRe = regexp.MustCompile(`\bbrew\s+shellenv\b`)

// activeLines are a file's lines that aren't comments.
func activeLines(text string) []string {
	out := []string{}
	for _, l := range strings.Split(text, "\n") {
		if l = strings.TrimSpace(l); l != "" && !strings.HasPrefix(l, "#") {
			out = append(out, l)
		}
	}
	return out
}

// setsUpBrew reports whether a line puts Homebrew on the PATH: brew shellenv,
// or an export of a PATH that has the prefix's bin folder in it.
func setsUpBrew(line, prefix string) bool {
	if shellenvRe.MatchString(line) {
		return true
	}
	return prefix != "" && strings.Contains(line, "PATH") && strings.Contains(line, filepath.Join(prefix, "bin"))
}

// shellLine is the line that sets Homebrew up in this shell, and the file it
// belongs in.
func shellLine(in Inputs, prefix string) (line, file string) {
	brew := filepath.Join(prefix, "bin/brew")
	switch filepath.Base(in.Shell) {
	case "bash", "sh":
		// Linuxbrew's instructions use ~/.bashrc, which Linux terminals read.
		if in.GOOS == "linux" {
			return `eval "$(` + brew + ` shellenv)"`, "~/.bashrc"
		}
		return `eval "$(` + brew + ` shellenv)"`, "~/.bash_profile"
	case "fish":
		return brew + " shellenv | source", "~/.config/fish/config.fish"
	}
	return `eval "$(` + brew + ` shellenv)"`, "~/.zprofile"
}

func checkShell(in Inputs, prefix string, p profile) Check {
	c := Check{ID: CheckShell, Status: StatusOK, Items: []string{}, Shadows: []Shadow{}, Commands: []Command{}}
	if prefix == "" {
		c.Status = StatusSkipped
		return c
	}
	for _, name := range p.Order {
		for _, l := range activeLines(p.Files[name]) {
			if setsUpBrew(l, prefix) {
				c.Items = []string{name}
				return c
			}
		}
	}
	c.Status = StatusWarning
	line, file := shellLine(in, prefix)
	c.Items = []string{file}
	c.Commands = append(c.Commands, Command{Kind: "shellLine", Text: line})
	appendCmd := "echo '" + line + "' >> " + file
	if filepath.Base(in.Shell) == "fish" {
		appendCmd = "mkdir -p ~/.config/fish && " + appendCmd
	}
	c.Commands = append(c.Commands, Command{Kind: "shellAppend", Text: appendCmd})
	if len(p.Unreadable) > 0 {
		c.Reason = "unreadable"
		c.Items = append(c.Items, p.Unreadable...)
	}
	return c
}

// A version manager that a profile sets up, the folder it puts first on the
// PATH, and the text that says the profile sets it up.
var profileManagers = []struct {
	marker string
	globs  []string
}{
	{"pyenv", []string{".pyenv/shims"}},
	{"asdf", []string{".asdf/shims"}},
	{"rbenv", []string{".rbenv/shims"}},
	{"nodenv", []string{".nodenv/shims"}},
	{"nvm.sh", []string{".nvm/versions/node/*/bin"}},
	{"NVM_DIR", []string{".nvm/versions/node/*/bin"}},
	{"conda initialize", []string{"miniconda3/bin", "anaconda3/bin", "miniforge3/bin", "mambaforge/bin"}},
	{".cargo/env", []string{".cargo/bin"}},
}

// profileDirs are folders the profile files put on the PATH of a terminal that
// a login shell run without a terminal doesn't have, found by reading the
// files. It is a guess from what version managers do, and is only used for
// the folders that exist.
func profileDirs(in Inputs, p profile) []string {
	out := []string{}
	var all strings.Builder
	for _, name := range p.Order {
		all.WriteString(strings.Join(activeLines(p.Files[name]), "\n"))
		all.WriteByte('\n')
	}
	text := all.String()
	for _, m := range profileManagers {
		if !strings.Contains(text, m.marker) {
			continue
		}
		for _, g := range m.globs {
			matches, _ := filepath.Glob(filepath.Join(in.Home, g))
			slices.Sort(matches)
			if len(matches) > 0 {
				out = append(out, matches[len(matches)-1])
			}
		}
	}
	return out
}

// FileLine is one line of a shell profile file.
type FileLine struct {
	File   string `json:"file"`
	Number int    `json:"number"`
	Text   string `json:"text"`
}

// ProfileLines are the lines, in the shell's profile files under home, that
// aren't comments and mention any of the words. It only reads. It is how a
// move off one Homebrew finds the lines that name it.
func ProfileLines(shell, home string, words ...string) []FileLine {
	out := []FileLine{}
	p := readProfile(Inputs{Shell: shell, Home: home})
	for _, name := range p.Order {
		for i, l := range strings.Split(p.Files[name], "\n") {
			t := strings.TrimSpace(l)
			if t == "" || strings.HasPrefix(t, "#") {
				continue
			}
			for _, w := range words {
				if strings.Contains(t, w) {
					out = append(out, FileLine{File: name, Number: i + 1, Text: t})
					break
				}
			}
		}
	}
	return out
}

// ShellLine is the line that sets Homebrew at prefix up in a shell, and the
// file it belongs in.
func ShellLine(goos, shell, prefix string) (line, file string) {
	return shellLine(Inputs{GOOS: goos, Shell: shell}, prefix)
}
