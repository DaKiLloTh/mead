package projectscan

import (
	"encoding/json"
	"regexp"
	"strings"

	"mead/internal/brew"
)

// maxDirect is how many formulae one Brewfile or README can name.
const maxDirect = 60

// parse reads one manifest and adds what it asks for. The text is untrusted:
// only recognised tool names and cleaned versions come out of it.
func parse(res *Result, kind, file, text string) {
	add := func(tool, version, detail string) {
		if tool == "" {
			return
		}
		res.Requirements = append(res.Requirements, Requirement{Tool: tool, Version: cleanVersion(version), File: file, Detail: detail})
	}
	switch kind {
	case "package.json":
		parsePackageJSON(text, add)
	case ".nvmrc", ".node-version":
		add("node", firstToken(text), "")
	case ".python-version":
		add("python", firstToken(text), "")
	case ".ruby-version":
		add("ruby", firstToken(text), "")
	case "pyproject.toml":
		parsePyproject(text, add)
	case "requirements":
		add("python", "", "")
		parseRequirements(text, add)
	case "pipfile":
		parsePipfile(text, add)
	case "gemfile":
		parseGemfile(text, add)
	case "go.mod":
		parseGoMod(text, add)
	case "cargo.toml":
		parseCargo(text, add)
	case "rust-toolchain", "rust-toolchain.toml":
		parseToolchain(text, add)
	case ".tool-versions":
		parseToolVersions(text, add)
	case "mise.toml", ".mise.toml":
		parseMise(text, add)
	case "dockerfile":
		res.HasDocker = true
		parseDockerfile(text, add)
	case "docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml":
		res.HasDocker = true
		parseCompose(text, add)
	case "makefile":
		parseMakefile(text, add)
	case "brewfile":
		res.HasBrewfile = res.HasBrewfile || !strings.Contains(file, "/")
		parseBrewfile(res, file, text)
	case "readme":
		parseReadme(res, file, text)
	}
}

type adder func(tool, version, detail string)

// lines gives the lines of a text without comments and blank lines, trimmed.
func lines(text string, comment string) []string {
	var out []string
	for _, l := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		l = strings.TrimSpace(l)
		if l == "" || strings.HasPrefix(l, comment) {
			continue
		}
		out = append(out, l)
	}
	return out
}

func firstToken(text string) string {
	for _, l := range lines(text, "#") {
		if f := strings.Fields(l); len(f) > 0 {
			return f[0]
		}
	}
	return ""
}

func parsePackageJSON(text string, add adder) {
	var p struct {
		Engines        map[string]any `json:"engines"`
		PackageManager string         `json:"packageManager"`
		Volta          map[string]any `json:"volta"`
	}
	if json.Unmarshal([]byte(text), &p) != nil {
		return
	}
	str := func(v any) string { s, _ := v.(string); return s }
	if v, ok := p.Engines["node"]; ok {
		add("node", str(v), "engines.node")
	} else if v, ok := p.Volta["node"]; ok {
		add("node", str(v), "volta.node")
	} else {
		add("node", "", "")
	}
	for _, name := range []string{"pnpm", "yarn", "bun"} {
		if v, ok := p.Engines[name]; ok {
			add(name, str(v), "engines."+name)
		}
	}
	if name, version, ok := strings.Cut(p.PackageManager, "@"); ok {
		switch name {
		case "pnpm", "yarn", "bun":
			add(name, strings.SplitN(version, "+", 2)[0], "packageManager")
		}
	}
}

var (
	tomlKey      = regexp.MustCompile(`^([A-Za-z0-9_.-]+|"[^"]+")\s*=\s*(.*)$`)
	tomlSection  = regexp.MustCompile(`^\[+([^\]]+)\]+`)
	quoted       = regexp.MustCompile(`["']([^"']*)["']`)
	requirement  = regexp.MustCompile(`^([A-Za-z0-9][A-Za-z0-9._-]*)`)
	gemLine      = regexp.MustCompile(`^gem\s+["']([^"']+)["']`)
	rubyLine     = regexp.MustCompile(`^ruby\s+["']([^"']+)["']`)
	goLine       = regexp.MustCompile(`^go\s+([0-9][0-9.]*)`)
	toolchain    = regexp.MustCompile(`^toolchain\s+go([0-9][0-9.]*)`)
	fromLine     = regexp.MustCompile(`(?i)^FROM\s+(?:--platform=\S+\s+)?(\S+)`)
	imageLine    = regexp.MustCompile(`^\s*-?\s*image:\s*["']?([^\s"']+)`)
	brewfileLine = regexp.MustCompile(`^(brew|cask|tap)\s+["']([^"']+)["']`)
)

func tomlValue(v string) string {
	if m := quoted.FindStringSubmatch(v); m != nil {
		return m[1]
	}
	return strings.TrimSpace(strings.SplitN(v, "#", 2)[0])
}

func parsePyproject(text string, add adder) {
	section := ""
	python := false
	for _, l := range lines(text, "#") {
		if m := tomlSection.FindStringSubmatch(l); m != nil && strings.HasPrefix(l, "[") {
			section = m[1]
			switch {
			case section == "tool.poetry" || strings.HasPrefix(section, "tool.poetry."):
				add("poetry", "", "[tool.poetry]")
			case strings.HasPrefix(section, "tool.uv"):
				add("uv", "", "[tool.uv]")
			}
			continue
		}
		m := tomlKey.FindStringSubmatch(l)
		if m == nil {
			continue
		}
		key, val := m[1], m[2]
		switch {
		case section == "project" && key == "requires-python":
			add("python", tomlValue(val), "requires-python")
			python = true
		case section == "tool.poetry.dependencies" && key == "python":
			add("python", tomlValue(val), "tool.poetry.dependencies")
			python = true
		}
	}
	if !python {
		add("python", "", "")
	}
}

func parseRequirements(text string, add adder) {
	for _, l := range lines(text, "#") {
		if strings.HasPrefix(l, "-") {
			continue
		}
		if m := requirement.FindStringSubmatch(l); m != nil {
			if t, ok := pyTools[strings.ToLower(m[1])]; ok {
				add(t, "", m[1]+" package")
			}
		}
	}
}

func parsePipfile(text string, add adder) {
	add("pipenv", "", "")
	section := ""
	for _, l := range lines(text, "#") {
		if m := tomlSection.FindStringSubmatch(l); m != nil && strings.HasPrefix(l, "[") {
			section = m[1]
			continue
		}
		if m := tomlKey.FindStringSubmatch(l); m != nil && section == "requires" {
			switch m[1] {
			case "python_version", "python_full_version":
				add("python", tomlValue(m[2]), "requires.python_version")
			}
		}
	}
}

func parseGemfile(text string, add adder) {
	ruby := false
	for _, l := range lines(text, "#") {
		if m := rubyLine.FindStringSubmatch(l); m != nil {
			add("ruby", m[1], "ruby")
			ruby = true
		}
		if m := gemLine.FindStringSubmatch(l); m != nil {
			if t, ok := gemTools[m[1]]; ok {
				add(t, "", m[1]+" gem")
			}
		}
	}
	if !ruby {
		add("ruby", "", "")
	}
}

func parseGoMod(text string, add adder) {
	found := false
	for _, l := range lines(text, "//") {
		if m := goLine.FindStringSubmatch(l); m != nil && !found {
			// go.mod's go line is the oldest Go that builds the module.
			add("go", ">="+m[1], "go")
			found = true
		}
	}
	if !found {
		add("go", "", "")
	}
}

func parseCargo(text string, add adder) {
	section := ""
	found := false
	for _, l := range lines(text, "#") {
		if m := tomlSection.FindStringSubmatch(l); m != nil && strings.HasPrefix(l, "[") {
			section = m[1]
			continue
		}
		if m := tomlKey.FindStringSubmatch(l); m != nil && section == "package" && m[1] == "rust-version" {
			add("rust", ">="+tomlValue(m[2]), "rust-version")
			found = true
		}
	}
	if !found {
		add("rust", "", "")
	}
}

func parseToolchain(text string, add adder) {
	channel := ""
	for _, l := range lines(text, "#") {
		if m := tomlKey.FindStringSubmatch(l); m != nil && m[1] == "channel" {
			channel = tomlValue(m[2])
		}
	}
	if channel == "" {
		// The old format is just the channel.
		channel = firstToken(text)
	}
	// stable, beta and nightly say no version; a number is one.
	if len(channel) > 0 && channel[0] >= '0' && channel[0] <= '9' {
		add("rust", ">="+channel, "channel")
		return
	}
	add("rust", "", "toolchain "+safeWord(channel))
}

// safeWord keeps a word to letters, digits and dashes, for use in a detail.
func safeWord(s string) string {
	out := []rune{}
	for _, r := range s {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '.' {
			out = append(out, r)
		}
		if len(out) >= 24 {
			break
		}
	}
	return string(out)
}

func parseToolVersions(text string, add adder) {
	for _, l := range lines(text, "#") {
		f := strings.Fields(strings.SplitN(l, "#", 2)[0])
		if len(f) < 1 {
			continue
		}
		if t := tool(f[0]); t != "" {
			v := ""
			if len(f) > 1 && f[1] != "system" && f[1] != "latest" {
				v = f[1]
			}
			add(t, v, f[0])
		}
	}
}

func parseMise(text string, add adder) {
	section := ""
	for _, l := range lines(text, "#") {
		if m := tomlSection.FindStringSubmatch(l); m != nil && strings.HasPrefix(l, "[") {
			section = m[1]
			continue
		}
		if section != "tools" {
			continue
		}
		if m := tomlKey.FindStringSubmatch(l); m != nil {
			name := strings.Trim(m[1], `"`)
			if t := tool(name); t != "" {
				add(t, tomlValue(m[2]), name)
			}
		}
	}
}

// imageTool maps a Docker image reference to a tool and version.
func imageTool(ref string, add adder) {
	if strings.Contains(ref, "$") {
		return
	}
	name, tag, _ := strings.Cut(ref, ":")
	name = strings.TrimPrefix(name, "docker.io/")
	name = strings.TrimPrefix(name, "library/")
	if i := strings.LastIndex(name, "/"); i >= 0 {
		// A registry's own image, such as ghcr.io/org/app, isn't a tool.
		if !strings.HasPrefix(name, "bitnami/") {
			return
		}
		name = name[i+1:]
	}
	t := tool(name)
	if t == "" {
		return
	}
	version := ""
	if tag != "" && tag[0] >= '0' && tag[0] <= '9' {
		// 22-alpine, 3.12-slim-bookworm, 1.22.3
		version = strings.SplitN(tag, "-", 2)[0]
	}
	add(t, version, "image "+safeWord(name))
}

func parseDockerfile(text string, add adder) {
	stages := map[string]bool{}
	for _, l := range lines(text, "#") {
		m := fromLine.FindStringSubmatch(l)
		if m == nil {
			continue
		}
		if i := strings.Index(strings.ToLower(l), " as "); i > 0 {
			stages[strings.ToLower(strings.TrimSpace(l[i+4:]))] = true
		}
		if stages[strings.ToLower(m[1])] || strings.EqualFold(m[1], "scratch") {
			continue
		}
		imageTool(m[1], add)
	}
}

func parseCompose(text string, add adder) {
	for _, l := range strings.Split(text, "\n") {
		if m := imageLine.FindStringSubmatch(l); m != nil {
			imageTool(m[1], add)
		}
	}
}

func parseMakefile(text string, add adder) {
	seen := map[string]bool{}
	for _, l := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		if !strings.HasPrefix(l, "\t") {
			continue
		}
		l = strings.TrimLeft(l, "\t @-+")
		for _, word := range strings.FieldsFunc(l, func(r rune) bool { return strings.ContainsRune(" \t|;&()`", r) }) {
			word = strings.TrimPrefix(word, "$(shell")
			if t, ok := commandTools[word]; ok && !seen[t] {
				seen[t] = true
				add(t, "", "Makefile runs "+word)
			}
		}
	}
}

// directName checks a name from a Brewfile or README. Another tap's package
// would make Homebrew add the tap, so those are only reported.
func directName(res *Result, name string, add func(string)) {
	if strings.Contains(name, "/") {
		res.Foreign = appendUnique(res.Foreign, safeName(name))
		return
	}
	if brew.ValidName(name) != nil {
		return
	}
	add(name)
}

func safeName(s string) string {
	if brew.ValidName(strings.ReplaceAll(s, "/", "-")) != nil || len(s) > 80 {
		return ""
	}
	return s
}

func appendUnique(list []string, s string) []string {
	if s == "" || len(list) >= 20 {
		return list
	}
	for _, x := range list {
		if x == s {
			return list
		}
	}
	return append(list, s)
}

func direct(res *Result, file, name string) {
	n := 0
	for _, r := range res.Requirements {
		if r.Formula != "" && r.File == file {
			n++
		}
	}
	if n >= maxDirect {
		res.Truncated = true
		return
	}
	res.Requirements = append(res.Requirements, Requirement{Tool: name, Formula: name, File: file, Detail: "names it"})
}

func parseBrewfile(res *Result, file, text string) {
	for _, l := range lines(text, "#") {
		m := brewfileLine.FindStringSubmatch(l)
		if m == nil {
			continue
		}
		switch m[1] {
		case "brew":
			directName(res, m[2], func(n string) { direct(res, file, n) })
		case "cask":
			if brew.ValidName(m[2]) == nil {
				res.Casks = appendUnique(res.Casks, m[2])
			}
		}
	}
}

// readmeLead says what may come before "brew install" on a README line for it to
// be a command and not a sentence.
func readmeLead(before string) bool {
	before = strings.TrimSpace(before)
	switch before {
	case "", "$", ">", "%", "$ sudo", "-", "*":
		return true
	}
	return strings.HasSuffix(before, "`") || strings.HasSuffix(before, "$")
}

// parseReadme finds `brew install` commands in a README. Only the names count.
func parseReadme(res *Result, file, text string) {
	for _, l := range strings.Split(text, "\n") {
		parts := strings.Split(l, "brew install")
		for k := 1; k < len(parts); k++ {
			before := parts[k-1]
			if k == 1 && !readmeLead(before) {
				break
			}
			if k > 1 {
				t := strings.TrimSpace(before)
				if !strings.HasSuffix(t, "&&") && !strings.HasSuffix(t, ";") {
					continue
				}
			}
			rest := parts[k]
			if j := strings.IndexAny(rest, "&|;#`)<>"); j >= 0 {
				rest = rest[:j]
			}
			cask := false
			for _, word := range strings.Fields(rest) {
				switch {
				case word == "--cask" || word == "--casks":
					cask = true
				case strings.HasPrefix(word, "-"):
				case cask:
					if brew.ValidName(word) == nil {
						res.Casks = appendUnique(res.Casks, word)
					}
				default:
					directName(res, word, func(n string) { direct(res, file, n) })
				}
			}
		}
	}
}
