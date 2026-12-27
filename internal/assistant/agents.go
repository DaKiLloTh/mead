// Package assistant lets mead chat with an AI agent the user already has. mead
// is a client of the Agent Client Protocol (ACP): it starts the agent over
// standard input and output, shows its replies, and offers it one tool server,
// mead's own MCP server, so every change still goes through mead's approval
// prompt and the user's Settings. See docs/assistant.md.
package assistant

import (
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"

	"mead/internal/dryrun"
)

// Agent is an installed program that speaks ACP.
type Agent struct {
	// ID is what AssistantStart takes.
	ID string `json:"id"`
	// Name is for the picker.
	Name string `json:"name"`
	// Path is the program that was found.
	Path string `json:"path"`
	// Source says where it came from: blank for a program found on the PATH,
	// SourceZed for a copy another app downloaded, SourceCustom for one the
	// user added.
	Source string `json:"source"`
	// Args are what it needs to speak ACP. Not sent to the UI.
	Args []string `json:"-"`
	// Env is added to the environment it starts with. Not sent to the UI.
	Env map[string]string `json:"-"`
}

// Where an agent came from.
const (
	SourceZed    = "zed"
	SourceCustom = "custom"
)

// known is every agent mead looks for. Each one lists the programs that speak
// ACP, with the arguments that switch that on. Sources and the month they were
// checked are in docs/assistant.md.
var known = []struct {
	id, name string
	bins     []string
	args     []string
}{
	{"claude", "Claude Code", []string{"claude-agent-acp", "claude-code-acp"}, nil},
	{"gemini", "Gemini CLI", []string{"gemini"}, []string{"--acp"}},
	{"codex", "Codex", []string{"codex-acp"}, nil},
	{"opencode", "OpenCode", []string{"opencode"}, []string{"acp"}},
	{"copilot", "GitHub Copilot CLI", []string{"copilot"}, []string{"--acp", "--stdio"}},
	{"auggie", "Augment Code", []string{"auggie"}, []string{"--acp"}},
	{"kimi", "Kimi CLI", []string{"kimi"}, []string{"acp"}},
	{"kiro", "Kiro CLI", []string{"kiro-cli"}, []string{"acp"}},
	{"vibe", "Mistral Vibe", []string{"vibe-acp"}, nil},
	{"qoder", "Qoder CLI", []string{"qoder"}, []string{"--acp"}},
	{"junie", "Junie", []string{"junie"}, []string{"--acp", "true"}},
}

// SearchDirs is where agents are looked for. mead is a GUI app, so its PATH is
// the system's short one. These are the places people install agents, plus
// Homebrew's bin folder, found the way mead finds brew (brewBin, blank if
// unknown).
func SearchDirs(path, home, brewBin string) []string {
	dirs := []string{}
	add := func(d string) {
		if d != "" && filepath.IsAbs(d) && !slices.Contains(dirs, d) {
			dirs = append(dirs, d)
		}
	}
	for _, d := range filepath.SplitList(path) {
		add(d)
	}
	add(brewBin)
	add("/opt/homebrew/bin")
	add("/usr/local/bin")
	if home != "" {
		for _, d := range []string{".local/bin", ".npm-global/bin", ".bun/bin", ".cargo/bin", ".volta/bin", ".claude/local"} {
			add(filepath.Join(home, d))
		}
	}
	return dirs
}

func isProgram(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular() && info.Mode().Perm()&0o111 != 0
}

// Detect finds the agents installed in dirs, in the order of known.
func Detect(dirs []string) []Agent {
	found := []Agent{}
	for _, k := range known {
		if p := findIn(dirs, k.bins); p != "" {
			found = append(found, Agent{ID: k.id, Name: k.name, Path: p, Args: slices.Clone(k.args)})
		}
	}
	return found
}

func findIn(dirs, bins []string) string {
	for _, b := range bins {
		for _, d := range dirs {
			if p := filepath.Join(d, b); isProgram(p) {
				return p
			}
		}
	}
	return ""
}

// childPath is the PATH an agent runs with: the search folders first, because
// adapters written in Node start with `env node`, which needs Homebrew's bin.
func childPath(dirs []string, current string) string {
	all := slices.Clone(dirs)
	for _, d := range filepath.SplitList(current) {
		if !slices.Contains(all, d) {
			all = append(all, d)
		}
	}
	return strings.Join(all, string(os.PathListSeparator))
}

// DirsEnv replaces every place agents are looked for, for tests and test
// builds: a colon-separated list of folders. When it is set nothing else is
// searched (not the PATH, Homebrew's folder, the folders in the home folder or
// Zed's), so a test can never start an agent that is really installed.
const DirsEnv = "MEAD_ASSISTANT_DIRS"

var logDisabledOnce sync.Once

// IsolatedDirs reports whether the search is overridden, and the folders to
// use if so. In dry run without DirsEnv it is overridden to nothing, and says
// so in the log.
func IsolatedDirs() (dirs []string, isolated bool) {
	if v, ok := os.LookupEnv(DirsEnv); ok {
		dirs = []string{}
		for _, d := range filepath.SplitList(v) {
			if d != "" && filepath.IsAbs(d) && !slices.Contains(dirs, d) {
				dirs = append(dirs, d)
			}
		}
		return dirs, true
	}
	if dryrun.Enabled() {
		logDisabledOnce.Do(func() {
			log.Println("assistant detection disabled in dry run (set " + DirsEnv + " to a folder of fake agents)")
		})
		return []string{}, true
	}
	return nil, false
}
