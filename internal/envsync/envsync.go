// Package envsync reads the state of Homebrew's version manager sync: brew
// nodenv-sync, pyenv-sync and rbenv-sync. Each one links the versions of node,
// python or ruby that Homebrew has installed (node, node@22, python@3.13,
// ruby...) into the manager's own versions folder, so nodenv, pyenv or rbenv
// can switch to them.
//
// This package only reads. It lists the manager's versions folder and the
// kegs in the Cellar, and says which versions have no link yet. The sync
// itself is brew's, run as a job by the app.
package envsync

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"mead/internal/brew"
)

// Manager states of a keg's version.
const (
	// StateSynced means the versions folder has a working link for it.
	StateSynced = "synced"
	// StateNotSynced means there is no link for it yet.
	StateNotSynced = "notSynced"
	// StateBlocked means the versions folder has a real folder with that
	// name, which the sync leaves alone.
	StateBlocked = "blocked"
)

// Keg is one installed version of a formula the manager can use.
type Keg struct {
	// Formula is node, node@22, python@3.13 and so on.
	Formula string `json:"formula"`
	// Version is the keg's version as Homebrew has it.
	Version string `json:"version"`
	// Link is the name the sync gives it in the versions folder, such as 22.11.0.
	Link  string `json:"link"`
	State string `json:"state"`
}

// Link is a link in the versions folder.
type Link struct {
	Name   string `json:"name"`
	Target string `json:"target"`
	// Broken is true when the target is gone, such as after an uninstall.
	// The sync removes broken links.
	Broken bool `json:"broken"`
}

// Manager is one version manager and what its sync would do.
type Manager struct {
	// ID is nodenv, pyenv or rbenv, and Command the brew command that syncs it.
	ID      string `json:"id"`
	Command string `json:"command"`
	// Language is Node, Python or Ruby.
	Language string `json:"language"`
	// Installed is true when the manager is on this Mac: its Homebrew
	// formula, a program on the PATH or its folder.
	Installed bool `json:"installed"`
	// Available is true when this Homebrew has the sync command.
	Available bool `json:"available"`
	// Root is the manager's folder and Versions its versions folder.
	Root     string `json:"root"`
	Versions string `json:"versions"`
	Kegs     []Keg  `json:"kegs"`
	// Links are what the versions folder holds now.
	Links []Link `json:"links"`
	// Broken counts Links whose target is gone.
	Broken int `json:"broken"`
	// NeedsSync is true when a keg has no link or a link is broken.
	NeedsSync bool `json:"needsSync"`
}

type spec struct {
	id, language string
	// formula is the Homebrew formula whose versions are linked: it and its
	// versioned siblings (formula@*).
	formula string
}

var specs = []spec{
	{"nodenv", "Node", "node"},
	{"pyenv", "Python", "python"},
	{"rbenv", "Ruby", "ruby"},
}

// IDs are the version managers there is a sync for.
func IDs() []string {
	out := make([]string, len(specs))
	for i, s := range specs {
		out[i] = s.id
	}
	return out
}

// Command is the brew command that syncs a manager, or "" for an id that has none.
func Command(id string) string {
	for _, s := range specs {
		if s.id == id {
			return id + "-sync"
		}
	}
	return ""
}

// Inputs is what the check reads, so tests can stand in for a Mac.
type Inputs struct {
	Home string
	// Prefix is Homebrew's prefix. Cellar is read from it, and the brew
	// commands from its Library.
	Prefix string
	// Getenv reads HOMEBREW_NODENV_ROOT and its kin. Nil reads the process.
	Getenv func(string) string
	// OnPath says whether a program is on the user's PATH or in a folder
	// version managers install to.
	OnPath func(program string) bool
}

// Load reads every manager. It lists folders and nothing else.
func Load(in Inputs) []Manager {
	if in.Getenv == nil {
		in.Getenv = os.Getenv
	}
	if in.OnPath == nil {
		in.OnPath = func(string) bool { return false }
	}
	out := make([]Manager, 0, len(specs))
	for _, s := range specs {
		out = append(out, load(in, s))
	}
	return out
}

func load(in Inputs, s spec) Manager {
	m := Manager{ID: s.id, Command: s.id + "-sync", Language: s.language, Kegs: []Keg{}, Links: []Link{}}
	m.Root = in.Getenv("HOMEBREW_" + strings.ToUpper(s.id) + "_ROOT")
	if m.Root == "" {
		m.Root = filepath.Join(in.Home, "."+s.id)
	}
	m.Versions = filepath.Join(m.Root, "versions")
	cellar := filepath.Join(in.Prefix, "Cellar")
	m.Installed = isDir(filepath.Join(cellar, s.id)) || in.OnPath(s.id) || isDir(m.Root)
	m.Available = hasCommand(in.Prefix, m.Command)
	m.Links = readLinks(m.Versions)
	for _, l := range m.Links {
		if l.Broken {
			m.Broken++
		}
	}
	for _, f := range formulae(cellar, s.formula) {
		for _, v := range subdirNames(filepath.Join(cellar, f)) {
			link := linkName(s.id, v)
			if link == "" {
				continue
			}
			k := Keg{Formula: f, Version: v, Link: link, State: StateNotSynced}
			st, err := os.Lstat(filepath.Join(m.Versions, link))
			switch {
			case err != nil:
			case st.Mode()&os.ModeSymlink != 0:
				if _, err := os.Stat(filepath.Join(m.Versions, link)); err == nil {
					k.State = StateSynced
				}
			case st.IsDir():
				k.State = StateBlocked
			}
			m.Kegs = append(m.Kegs, k)
			if k.State == StateNotSynced {
				m.NeedsSync = true
			}
		}
	}
	if m.Broken > 0 {
		m.NeedsSync = true
	}
	return m
}

func isDir(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

// hasCommand reports whether this Homebrew has the dev command. Homebrew's
// code is in the prefix's Library, or in its Homebrew folder on an Intel Mac.
func hasCommand(prefix, name string) bool {
	for _, base := range []string{prefix, filepath.Join(prefix, "Homebrew")} {
		if st, err := os.Stat(filepath.Join(base, "Library", "Homebrew", "cmd", name+".rb")); err == nil && !st.IsDir() {
			return true
		}
	}
	return false
}

// formulae lists the Cellar folders of a formula and its versioned siblings.
func formulae(cellar, base string) []string {
	var out []string
	for _, n := range subdirNames(cellar) {
		if n == base || strings.HasPrefix(n, base+"@") {
			out = append(out, n)
		}
	}
	return out
}

func subdirNames(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") {
			continue
		}
		if st, err := os.Stat(filepath.Join(dir, e.Name())); err == nil && st.IsDir() {
			out = append(out, e.Name())
		}
	}
	sort.Strings(out)
	return out
}

var versionRe = regexp.MustCompile(`^(\d+)(?:\.(\d+))?(?:\.(\d+))?`)

// linkName is the name the sync gives a keg of the version in the manager's
// versions folder: major.minor.patch, as brew's Keg#version reads it. A
// revision such as _1 is dropped. It is "" for a version with no number.
func linkName(manager, version string) string {
	m := versionRe.FindStringSubmatch(version)
	if m == nil {
		return ""
	}
	n := func(s string) int { i, _ := strconv.Atoi(s); return i }
	return strconv.Itoa(n(m[1])) + "." + strconv.Itoa(n(m[2])) + "." + strconv.Itoa(n(m[3]))
}

func readLinks(dir string) []Link {
	out := []Link{}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return out
	}
	for _, e := range entries {
		if e.Type()&os.ModeSymlink == 0 {
			continue
		}
		p := filepath.Join(dir, e.Name())
		target, _ := os.Readlink(p)
		_, statErr := os.Stat(p)
		out = append(out, Link{Name: e.Name(), Target: target, Broken: statErr != nil})
	}
	return out
}

// LiveInputs reads this Mac: the user's home, the prefix of the Homebrew mead
// uses and the real PATH.
func LiveInputs() Inputs {
	home, _ := os.UserHomeDir()
	in := Inputs{Home: home}
	if p, err := brew.ResolveBrewPath(); err == nil {
		in.Prefix = filepath.Dir(filepath.Dir(p))
	}
	in.OnPath = func(program string) bool {
		if _, err := exec.LookPath(program); err == nil {
			return true
		}
		// An app opened from the Dock has a short PATH, so look where the managers install.
		for _, p := range []string{
			filepath.Join(in.Prefix, "bin", program),
			filepath.Join(home, "."+program, "bin", program),
		} {
			if st, err := os.Stat(p); err == nil && !st.IsDir() {
				return true
			}
		}
		return false
	}
	return in
}
