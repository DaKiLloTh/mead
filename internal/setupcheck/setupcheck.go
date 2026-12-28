// Package setupcheck looks at how Homebrew is set up on this Mac and says what
// will go wrong and why: an account that isn't an administrator, a prefix the
// user can't write to, a non-standard prefix, more than one Homebrew, tools
// that hide Homebrew's on the PATH, a shell that doesn't know about Homebrew,
// and casks that need an administrator's password.
//
// It only reads. It never runs sudo, never changes a file and never edits a
// shell profile: where there is something to fix it offers the command or the
// line for the user to run themselves.
package setupcheck

import (
	"path/filepath"
	"strings"
)

// Status of one check.
const (
	StatusOK      = "ok"
	StatusInfo    = "info"
	StatusWarning = "warning"
	StatusProblem = "problem"
	// StatusSkipped is a check that needs Homebrew, which isn't there.
	StatusSkipped = "skipped"
)

// Check IDs. The frontend writes its text from them.
const (
	CheckBrew      = "brew"
	CheckAdmin     = "admin"
	CheckOwnership = "ownership"
	CheckPrefix    = "prefix"
	CheckBrews     = "brews"
	CheckShell     = "shell"
	CheckShadow    = "shadow"
	CheckCasks     = "casks"
)

// Command is something to copy and run (or paste) by hand. Kind says what it
// is, so the frontend can label it.
type Command struct {
	Kind string `json:"kind"`
	Text string `json:"text"`
}

// Shadow is a folder earlier on the PATH than Homebrew's bin that holds a
// program of the same name as one of Homebrew's, so that program wins.
type Shadow struct {
	Dir string `json:"dir"`
	// Source is what the folder belongs to: pyenv, asdf, nvm, rbenv, nodenv,
	// conda, cargo, macports, system, otherBrew or other.
	Source string `json:"source"`
	// Names are the programs, with the Homebrew formula each one belongs to
	// in Formulae at the same index.
	Names    []string `json:"names"`
	Formulae []string `json:"formulae"`
	// Total is how many there are, which can be more than Names lists.
	Total int `json:"total"`
	// FromProfile is true when the folder isn't on the PATH of a login shell
	// but a shell profile sets it up, so it is there in a terminal.
	FromProfile bool `json:"fromProfile"`
}

// Check is the result of one question.
type Check struct {
	ID     string `json:"id"`
	Status string `json:"status"`
	// Reason picks a variant of the explanation, when there is more than one.
	Reason string `json:"reason"`
	// Items are the paths, names or files the explanation is about.
	Items    []string  `json:"items"`
	Shadows  []Shadow  `json:"shadows"`
	Commands []Command `json:"commands"`
}

// Report is everything found.
type Report struct {
	// Brew is the brew mead uses, empty when it isn't found. Prefix is its prefix.
	Brew   string `json:"brew"`
	Prefix string `json:"prefix"`
	// PathBrew is the first brew on the user's PATH, which is the one a
	// terminal runs. It is empty when there is none.
	PathBrew string `json:"pathBrew"`
	User     string `json:"user"`
	Shell    string `json:"shell"`
	// Checks has every check, in the order to show them.
	Checks []Check `json:"checks"`
	// Attention is how many checks have a warning or a problem.
	Attention int `json:"attention"`
}

// Cask is an installed cask and whether it installs with a package that asks
// for an administrator's password.
type Cask struct {
	Name string
	Pkg  bool
}

// Inputs is everything a check reads, so tests can stand in for a Mac.
type Inputs struct {
	// GOOS and Arch ("arm64" or "x86_64") say which standard prefix to expect.
	GOOS, Arch string
	Home, User string
	// IntelPrefix is where an Intel Homebrew would be. Blank means /usr/local.
	IntelPrefix string
	// Shell is $SHELL.
	Shell string
	// Path is the PATH of the user's shell, not mead's own.
	Path string
	// Candidates are the places to look for a brew besides the PATH.
	Candidates []string
	// BrewPath is the brew mead uses, or empty.
	BrewPath string
	// Groups are the names of the user's groups; UID and GIDs say who they are.
	Groups []string
	UID    int
	GIDs   []int
	// Casks are the installed casks. CaskAppDir is mead's cask folder setting.
	Casks      []Cask
	CaskAppDir string
}

// Run does every check.
func Run(in Inputs) Report {
	r := Report{Brew: in.BrewPath, User: in.User, Shell: in.Shell}
	if in.BrewPath != "" {
		r.Prefix = prefixOf(in.BrewPath)
	}
	profile := readProfile(in)
	path := splitPath(in.Path)
	extra := profileDirs(in, profile)
	for _, d := range path {
		if p := filepath.Join(d, "brew"); isFile(p) {
			r.PathBrew = p
			break
		}
	}
	r.Checks = []Check{
		checkBrew(in),
		checkAdmin(in),
		checkOwnership(in, r.Prefix),
		checkPrefix(in, r.Prefix),
		checkBrews(in, r.Prefix, path),
		checkShell(in, r.Prefix, profile),
		checkShadow(in, r.Prefix, path, extra),
		checkCasks(in),
	}
	for _, c := range r.Checks {
		if c.Status == StatusWarning || c.Status == StatusProblem {
			r.Attention++
		}
	}
	return r
}

// prefixOf is Homebrew's prefix for a brew path: two folders up from bin/brew.
func prefixOf(brewPath string) string {
	return filepath.Dir(filepath.Dir(brewPath))
}

func splitPath(p string) []string {
	out := []string{}
	for _, d := range strings.Split(p, ":") {
		if d = strings.TrimSpace(d); d != "" {
			out = append(out, filepath.Clean(d))
		}
	}
	return out
}

// StandardPrefix is where Homebrew installs by default on this system.
func StandardPrefix(goos, arch string) string {
	switch {
	case goos == "linux":
		return "/home/linuxbrew/.linuxbrew"
	case arch == "arm64":
		return "/opt/homebrew"
	}
	return "/usr/local"
}
