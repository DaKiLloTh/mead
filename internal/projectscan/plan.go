package projectscan

import (
	"fmt"
	"path"
	"slices"
	"sort"
	"strings"
)

// Statuses of an item in the plan.
const (
	// StatusInstall means Homebrew has it and this Mac doesn't.
	StatusInstall = "install"
	// StatusInstalled means a Homebrew formula here meets what the project asks.
	StatusInstalled = "installed"
	// StatusMismatch means a formula of the tool is installed, but not the version asked for.
	StatusMismatch = "mismatch"
	// StatusManaged means a version manager (asdf, mise, nvm, pyenv...) supplies it here.
	StatusManaged = "managed"
	// StatusElsewhere means the command is on this Mac, from something other than Homebrew.
	StatusElsewhere = "elsewhere"
	// StatusUnavailable means Homebrew has no formula for it.
	StatusUnavailable = "unavailable"
)

// Shadow is a folder earlier on the PATH than Homebrew's that holds programs
// that hide Homebrew's own. It comes from the setup checks.
type Shadow struct {
	// Source is what the folder belongs to: nvm, asdf, pyenv, conda, system...
	Source   string
	Formulae []string
}

// Env is what the plan is worked out against: this Mac. Tests stand in for it.
type Env struct {
	// Installed is every installed formula and its version.
	Installed map[string]string
	// Exists says whether Homebrew has a formula by that name. Nil means all do.
	Exists func(name string) bool
	// Shadows are the programs on the PATH that hide Homebrew's.
	Shadows []Shadow
	// Managers are the version managers on this Mac.
	Managers []string
	// Found is where a command is on the PATH, or "".
	Found func(command string) string
	// Prefix is Homebrew's folder.
	Prefix string
}

// Origin is one file that asks for a tool.
type Origin struct {
	File    string `json:"file"`
	Detail  string `json:"detail,omitempty"`
	Version string `json:"version,omitempty"`
}

// Alternative is how a version manager the user has would do the same.
type Alternative struct {
	Manager string `json:"manager"`
	// Command is to run in the project's folder.
	Command string `json:"command"`
}

// Item is one tool in the plan.
type Item struct {
	Tool string `json:"tool"`
	// Formula is what installing would add. Blank when nothing can be.
	Formula string `json:"formula"`
	// Versioned is true for a formula such as node@22, which Homebrew may keep out of the PATH.
	Versioned bool `json:"versioned"`
	// Wanted is the version the project asks for, as written. Blank for any.
	Wanted  string   `json:"wanted"`
	Sources []Origin `json:"sources"`
	// Conflict is true when files disagree about the version.
	Conflict bool   `json:"conflict"`
	Status   string `json:"status"`
	// InstalledFormula and InstalledVersion are the Homebrew package here that
	// meets it (installed) or is in the way (mismatch).
	InstalledFormula string `json:"installedFormula,omitempty"`
	InstalledVersion string `json:"installedVersion,omitempty"`
	// Path is where the command is, for elsewhere and managed.
	Path string `json:"path,omitempty"`
	// Shadowed is what hides Homebrew's version on the PATH (nvm, asdf, ...).
	Shadowed    string       `json:"shadowed,omitempty"`
	Alternative *Alternative `json:"alternative,omitempty"`
	// Selected is whether it's ticked to start with.
	Selected bool `json:"selected"`
	// FromReadme is true when only a README asked for it, which mead trusts least.
	FromReadme bool `json:"fromReadme,omitempty"`
	// Explain is a sentence in English, for an assistant. The window writes its own.
	Explain string `json:"explain"`
}

// Plan is what a project needs and what this Mac has of it.
type Plan struct {
	Name        string     `json:"name"`
	Path        string     `json:"path"`
	Files       []FileRead `json:"files"`
	Skipped     []Skipped  `json:"skipped"`
	Items       []Item     `json:"items"`
	Casks       []string   `json:"casks"`
	Foreign     []string   `json:"foreign"`
	HasBrewfile bool       `json:"hasBrewfile"`
	HasDocker   bool       `json:"hasDocker"`
	Truncated   bool       `json:"truncated"`
	Managers    []string   `json:"managers"`
	// Brewfile is the file for what is ticked to begin with.
	Brewfile string `json:"brewfile"`
}

func filePriority(file string) int {
	base := strings.ToLower(path.Base(file))
	switch {
	case base == ".tool-versions" || strings.HasSuffix(base, "mise.toml"):
		return 0
	case base == ".nvmrc" || base == ".node-version" || base == ".python-version" || base == ".ruby-version" || strings.HasPrefix(base, "rust-toolchain"):
		return 1
	case strings.HasPrefix(base, "dockerfile") || strings.Contains(base, "compose"):
		return 3
	case base == "brewfile" || strings.HasPrefix(base, "readme"):
		return 4
	}
	return 2
}

type group struct {
	tool    string
	reqs    []Requirement
	formula string // set when a Brewfile or README named it
}

func groupOf(reqs []Requirement) []*group {
	index := map[string]*group{}
	var out []*group
	for _, r := range reqs {
		key := r.Tool
		if r.Formula != "" {
			if t, ok := toolForFormula(r.Formula); ok {
				key = t
			}
		}
		g := index[key]
		if g == nil {
			g = &group{tool: key}
			index[key] = g
			out = append(out, g)
		}
		g.reqs = append(g.reqs, r)
		if r.Formula != "" && g.formula == "" {
			g.formula = r.Formula
		}
	}
	for _, g := range out {
		sort.SliceStable(g.reqs, func(i, j int) bool {
			a, b := g.reqs[i], g.reqs[j]
			if pa, pb := filePriority(a.File), filePriority(b.File); pa != pb {
				return pa < pb
			}
			return strings.Count(a.File, "/") < strings.Count(b.File, "/")
		})
	}
	return out
}

func toolForFormula(formula string) (string, bool) {
	for name, info := range catalog {
		if info.formula == formula && !strings.Contains(formula, "@") {
			return name, true
		}
	}
	return "", false
}

// family lists the installed formulae that are versions of base: base itself and base@N.
func family(installed map[string]string, base string) []string {
	var out []string
	for name := range installed {
		if name == base || strings.HasPrefix(name, base+"@") {
			out = append(out, name)
		}
	}
	sort.Strings(out)
	return out
}

func contains(list []string, s string) bool { return slices.Contains(list, s) }

// Build works out the plan for a scan against this Mac.
func Build(res *Result, env Env) *Plan {
	p := &Plan{
		Name: res.Name, Path: res.Path, Files: res.Files, Skipped: res.Skipped, Items: []Item{},
		Casks: res.Casks, Foreign: res.Foreign, HasBrewfile: res.HasBrewfile, HasDocker: res.HasDocker,
		Truncated: res.Truncated, Managers: displayManagers(env.Managers),
	}
	if p.Managers == nil {
		p.Managers = []string{}
	}
	for _, g := range groupOf(res.Requirements) {
		p.Items = append(p.Items, resolve(g, env))
	}
	// Ticked and still to do first, then the rest, each kept in the order the files gave.
	rank := map[string]int{StatusInstall: 0, StatusMismatch: 0, StatusManaged: 1, StatusElsewhere: 2, StatusInstalled: 3, StatusUnavailable: 4}
	sort.SliceStable(p.Items, func(i, j int) bool { return rank[p.Items[i].Status] < rank[p.Items[j].Status] })
	var names []string
	for _, it := range p.Items {
		if it.Selected {
			names = append(names, it.Formula)
		}
	}
	p.Brewfile = Brewfile(res.Name, names)
	return p
}

// Brewfile writes a Brewfile for the formulae.
func Brewfile(project string, formulae []string) string {
	var b strings.Builder
	b.WriteString("# Tools for " + oneLine(project) + ", from its own files, written by mead.\n")
	for _, f := range formulae {
		fmt.Fprintf(&b, "brew %q\n", f)
	}
	return b.String()
}

func oneLine(s string) string {
	s = strings.NewReplacer("\n", " ", "\r", " ").Replace(s)
	if len(s) > 60 {
		s = s[:60]
	}
	return s
}

func resolve(g *group, env Env) Item {
	it := Item{Tool: g.tool, Sources: []Origin{}}
	for _, r := range g.reqs {
		it.Sources = append(it.Sources, Origin{File: r.File, Detail: r.Detail, Version: r.Version})
	}
	it.FromReadme = true
	for _, r := range g.reqs {
		if !strings.HasPrefix(strings.ToLower(path.Base(r.File)), "readme") {
			it.FromReadme = false
		}
	}
	info, known := catalog[g.tool]
	if !known {
		return resolveDirect(it, g, env)
	}
	it.Wanted = pickWanted(g.reqs)
	it.Conflict = conflicts(g.reqs, info.style)
	specs := parseSpecs(it.Wanted)

	// Does a Homebrew formula here meet it?
	base := info.formula
	fam := family(env.Installed, base)
	satisfied := ""
	for _, sp := range specs {
		if pin := sp.pinOf(info.style); pin != nil {
			versioned := base + "@" + joinParts(pin)
			if _, ok := env.Installed[versioned]; ok {
				satisfied = versioned
			} else if v, ok := env.Installed[base]; ok && sp.met(versionNumbers(v), info.style) {
				satisfied = base
			}
		} else {
			for _, name := range fam {
				if sp.met(versionNumbers(env.Installed[name]), info.style) {
					satisfied = name
					break
				}
			}
		}
		if satisfied != "" {
			break
		}
	}

	// What installing would add: the newest clause asked for.
	last := specs[len(specs)-1]
	it.Formula = base
	if pin := last.pinOf(info.style); pin != nil {
		it.Formula = base + "@" + joinParts(pin)
		it.Versioned = true
	}

	if satisfied != "" {
		it.InstalledFormula, it.InstalledVersion = satisfied, env.Installed[satisfied]
	} else if len(fam) > 0 {
		it.InstalledFormula, it.InstalledVersion = fam[0], env.Installed[fam[0]]
	}

	// Does something else supply it?
	managers := detect(g, info, env)
	command := info.command
	if command == "" {
		command = g.tool
	}
	if sh := shadowOf(env, base, it.Formula, satisfied); sh != "" {
		it.Shadowed = sh
		it.Status = StatusManaged
		it.Path = notBrew(env, command)
		if cmd, ok := managerCommands[sh]; ok && contains(info.managers, sh) {
			it.Alternative = &Alternative{Manager: sh, Command: cmd}
		}
		it.Explain = explain(it, g.tool)
		return it
	}
	if satisfied != "" {
		it.Status = StatusInstalled
		it.Explain = explain(it, g.tool)
		return it
	}
	if m := managers; m != "" {
		it.Status = StatusManaged
		it.Alternative = &Alternative{Manager: m, Command: managerCommands[m]}
		it.Path = notBrew(env, command)
		it.Explain = explain(it, g.tool)
		return it
	}
	if it.Wanted == "" {
		if path := notBrew(env, command); path != "" {
			it.Status, it.Path = StatusElsewhere, path
			it.Explain = explain(it, g.tool)
			return it
		}
	}
	if env.Exists != nil && !env.Exists(it.Formula) {
		it.Status = StatusUnavailable
		it.Formula, it.Versioned = "", false
		if m := firstPresent(info.managers, env.Managers); m != "" {
			it.Alternative = &Alternative{Manager: m, Command: managerCommands[m]}
		}
		it.Explain = explain(it, g.tool)
		return it
	}
	it.Status = StatusInstall
	if len(fam) > 0 && satisfied == "" {
		it.Status = StatusMismatch
		if hasKey(env.Installed, it.Formula) {
			// The formula is here but older, and install would do nothing: an upgrade is the way.
			it.Formula, it.Versioned = "", false
			it.Explain = explain(it, g.tool)
			return it
		}
	}
	it.Selected = !it.FromReadme
	it.Explain = explain(it, g.tool)
	return it
}

func resolveDirect(it Item, g *group, env Env) Item {
	it.Formula = g.formula
	if it.Formula == "" {
		it.Formula = g.tool
	}
	switch {
	case env.Installed[it.Formula] != "" || hasKey(env.Installed, it.Formula):
		it.Status = StatusInstalled
		it.InstalledFormula, it.InstalledVersion = it.Formula, env.Installed[it.Formula]
	case env.Exists != nil && !env.Exists(it.Formula):
		it.Status = StatusUnavailable
		it.Formula = ""
	default:
		it.Status = StatusInstall
		it.Selected = !it.FromReadme
	}
	it.Explain = explain(it, g.tool)
	return it
}

func hasKey(m map[string]string, k string) bool { _, ok := m[k]; return ok }

// pickWanted is the version the most trusted file asks for.
func pickWanted(reqs []Requirement) string {
	for _, r := range reqs {
		if r.Version != "" {
			return r.Version
		}
	}
	return ""
}

// conflicts says whether two files pin the tool to different versions.
func conflicts(reqs []Requirement, st style) bool {
	var seen []int
	for _, r := range reqs {
		if r.Version == "" {
			continue
		}
		pin := parseSpecs(r.Version)[0].pinOf(st)
		if pin == nil {
			continue
		}
		if seen != nil && compare(seen, pin) != 0 {
			return true
		}
		seen = pin
	}
	return false
}

// shadowOf is the manager whose programs hide Homebrew's for this tool.
func shadowOf(env Env, names ...string) string {
	for _, s := range env.Shadows {
		for _, f := range s.Formulae {
			for _, n := range names {
				if n != "" && (f == n || strings.HasPrefix(n, f+"@")) {
					return s.Source
				}
			}
		}
	}
	return ""
}

// detect is the version manager here that the project's own files point at, or "".
func detect(g *group, info toolInfo, env Env) string {
	implied := []string{}
	for _, r := range g.reqs {
		if m, ok := managerForFile[strings.ToLower(path.Base(r.File))]; ok {
			implied = append(implied, m)
		}
	}
	for _, m := range env.Managers {
		if !contains(info.managers, m) {
			continue
		}
		for _, want := range implied {
			// .tool-versions is read by asdf and mise alike.
			if want == m || (want == "asdf" || want == "mise") && (m == "asdf" || m == "mise") {
				return m
			}
		}
	}
	return ""
}

func firstPresent(supply, have []string) string {
	for _, m := range supply {
		if contains(have, m) {
			return m
		}
	}
	return ""
}

// notBrew is where a command is, unless it's Homebrew's own.
func notBrew(env Env, command string) string {
	if env.Found == nil {
		return ""
	}
	p := env.Found(command)
	if p == "" || env.Prefix != "" && strings.HasPrefix(p, env.Prefix+"/") {
		return ""
	}
	return p
}

// explain is the item in a sentence, in English, for an assistant.
func explain(it Item, tool string) string {
	want := tool
	if it.Wanted != "" {
		want += " " + it.Wanted
	}
	switch it.Status {
	case StatusInstalled:
		return fmt.Sprintf("%s: already installed as %s %s.", want, it.InstalledFormula, it.InstalledVersion)
	case StatusInstall:
		s := fmt.Sprintf("%s: not installed. brew install %s would add it.", want, it.Formula)
		if it.Versioned {
			s += " Versioned formulae are often keg-only: brew says how to put it on the PATH."
		}
		return s
	case StatusMismatch:
		if it.Formula == "" {
			return fmt.Sprintf("%s: %s %s is installed, which is older than the project asks for. Upgrading it (mead's Updates view) is the way: install would do nothing.", want, it.InstalledFormula, it.InstalledVersion)
		}
		return fmt.Sprintf("%s: %s %s is installed, which isn't what the project asks for. brew install %s would add the right one next to it.", want, it.InstalledFormula, it.InstalledVersion, it.Formula)
	case StatusManaged:
		s := fmt.Sprintf("%s: supplied by a version manager here", want)
		if it.Shadowed != "" {
			s = fmt.Sprintf("%s: the one on the PATH comes from %s, which hides Homebrew's", want, it.Shadowed)
		}
		if it.Alternative != nil {
			s += fmt.Sprintf(". Don't fight it: run %q in the project's folder.", it.Alternative.Command)
		} else {
			s += "."
		}
		return s
	case StatusElsewhere:
		return fmt.Sprintf("%s: found at %s, not from Homebrew. mead doesn't run it, so its version isn't known.", want, it.Path)
	}
	return fmt.Sprintf("%s: Homebrew has no formula for it.", want)
}

// displayManagers gives the managers by the name people know them by.
func displayManagers(ids []string) []string {
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if n, ok := managerNames[id]; ok {
			id = n
		}
		out = append(out, id)
	}
	return out
}
