package brew

import (
	"fmt"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

// BrewfileEntry is one entry of a Brewfile: a tap, brew, cask, mas, vscode or
// other line. A line that carries on over several lines is one entry.
type BrewfileEntry struct {
	Kind string `json:"kind"`
	Name string `json:"name"`
	// Start and End are the entry's first and last line, counting from 0.
	Start int `json:"-"`
	End   int `json:"-"`
}

// BrewfileRef names an installed package.
type BrewfileRef struct {
	Name   string `json:"name"`
	IsCask bool   `json:"isCask"`
	Tap    string `json:"tap"`
}

// BrewfileDiff is how a Brewfile differs from this Mac.
type BrewfileDiff struct {
	Path   string `json:"path"`
	Exists bool   `json:"exists"`
	// NotInstalled are the file's taps, formulae and casks this Mac doesn't have.
	NotInstalled []BrewfileEntry `json:"notInstalled"`
	// NotInFile are the formulae and casks you installed yourself that the file
	// doesn't list. Dependencies are left out.
	NotInFile []BrewfileRef `json:"notInFile"`
	// InSync counts the entries that match.
	InSync int `json:"inSync"`
	// Other counts entries mead can't compare, such as mas and vscode lines.
	Other int `json:"other"`
}

var brewfileEntryRe = regexp.MustCompile(`^\s*(tap|brew|cask|mas|vscode|whalebrew|go|cargo|uv|flatpak|winget|krew|npm)\b\s*\(?\s*(?:"([^"]+)"|'([^']+)')`)

// ParseBrewfile reads the entries from a Brewfile's text. Comments, blank
// lines and anything it doesn't recognise are skipped.
func ParseBrewfile(text string) []BrewfileEntry {
	lines := splitBrewfileLines(text)
	var entries []BrewfileEntry
	for i := 0; i < len(lines); i++ {
		m := brewfileEntryRe.FindStringSubmatch(lines[i])
		if m == nil {
			continue
		}
		name := m[2]
		if name == "" {
			name = m[3]
		}
		e := BrewfileEntry{Kind: m[1], Name: strings.TrimSpace(name), Start: i, End: i}
		for e.End+1 < len(lines) && continuesOnNextLine(lines[e.End]) {
			e.End++
		}
		entries = append(entries, e)
		i = e.End
	}
	return entries
}

func splitBrewfileLines(text string) []string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.TrimSuffix(text, "\n")
	if text == "" {
		return nil
	}
	return strings.Split(text, "\n")
}

// continuesOnNextLine is true when a line ends with a comma, which in a
// Brewfile means its options carry on below.
func continuesOnNextLine(line string) bool {
	return strings.HasSuffix(strings.TrimRight(stripBrewfileComment(line), " \t"), ",")
}

// stripBrewfileComment cuts a trailing # comment, leaving any # inside quotes.
func stripBrewfileComment(line string) string {
	var quote rune
	for i, r := range line {
		switch {
		case quote != 0:
			if r == quote {
				quote = 0
			}
		case r == '"' || r == '\'':
			quote = r
		case r == '#':
			return line[:i]
		}
	}
	return line
}

// sameBrewfileName reports whether a Brewfile entry names the package: either
// the full name or the short name, so "homebrew/core/wget" matches "wget".
func sameBrewfileName(entry, name string) bool {
	entry, name = strings.ToLower(entry), strings.ToLower(name)
	return entry == name || path.Base(entry) == path.Base(name)
}

// DiffBrewfile compares a Brewfile's entries with what's installed and tapped.
func DiffBrewfile(entries []BrewfileEntry, pkgs []BrewPackage, taps []string) BrewfileDiff {
	d := BrewfileDiff{NotInstalled: []BrewfileEntry{}, NotInFile: []BrewfileRef{}}
	tapped := map[string]bool{}
	for _, t := range taps {
		tapped[strings.ToLower(t)] = true
	}
	for _, e := range entries {
		switch e.Kind {
		case "tap":
			if tapped[strings.ToLower(e.Name)] {
				d.InSync++
			} else {
				d.NotInstalled = append(d.NotInstalled, e)
			}
		case "brew", "cask":
			if slices.ContainsFunc(pkgs, func(p BrewPackage) bool {
				return p.IsCask == (e.Kind == "cask") && (sameBrewfileName(e.Name, p.Name) || sameBrewfileName(e.Name, p.FullName))
			}) {
				d.InSync++
			} else {
				d.NotInstalled = append(d.NotInstalled, e)
			}
		default:
			d.Other++
		}
	}
	for _, p := range pkgs {
		if !p.IsCask && !p.InstalledOnRequest {
			continue
		}
		kind := "brew"
		if p.IsCask {
			kind = "cask"
		}
		if !slices.ContainsFunc(entries, func(e BrewfileEntry) bool {
			return e.Kind == kind && (sameBrewfileName(e.Name, p.Name) || sameBrewfileName(e.Name, p.FullName))
		}) {
			d.NotInFile = append(d.NotInFile, BrewfileRef{Name: p.Name, IsCask: p.IsCask, Tap: p.Tap})
		}
	}
	slices.SortFunc(d.NotInFile, func(a, b BrewfileRef) int { return strings.Compare(a.Name, b.Name) })
	return d
}

// BrewfileKind is the Brewfile keyword for a package.
func BrewfileKind(isCask bool) string {
	if isCask {
		return "cask"
	}
	return "brew"
}

// AddToBrewfile adds a line for the entry after the last line of its kind, or
// at the end if the file has none. Everything else stays as it was. The bool
// is false when the file already lists it.
func AddToBrewfile(text, kind, name string) (string, bool, error) {
	name = strings.TrimSpace(name)
	// A Brewfile is Ruby: "#{...}" in a string runs code, and "\" and "$"
	// start escapes and variables, so none of them can go in a name.
	if name == "" || strings.ContainsAny(name, "\"\n\r#\\$") || strings.ContainsFunc(name, unicode.IsControl) {
		return text, false, fmt.Errorf("%q isn't a name a Brewfile can list", name)
	}
	switch kind {
	case "tap":
		if err := ValidTap(name); err != nil {
			return text, false, err
		}
	case "brew", "cask":
		if err := ValidName(name); err != nil {
			return text, false, err
		}
	}
	if !brewfileEntryRe.MatchString(kind + ` "x"`) {
		return text, false, fmt.Errorf("unknown Brewfile entry type %q", kind)
	}
	entries := ParseBrewfile(text)
	for _, e := range entries {
		if e.Kind == kind && strings.EqualFold(e.Name, name) {
			return text, false, nil
		}
	}
	lines := splitBrewfileLines(text)
	line := fmt.Sprintf("%s %q", kind, name)
	at := len(lines)
	for _, e := range entries {
		if e.Kind == kind {
			at = e.End + 1
		}
	}
	if kind == "tap" && at == len(lines) && len(entries) > 0 {
		// A new tap goes above the first entry, as taps come first.
		at = entries[0].Start
		lines = slices.Insert(lines, at, line, "")
		return strings.Join(lines, "\n") + "\n", true, nil
	}
	if at == len(lines) && len(lines) > 0 && strings.TrimSpace(lines[len(lines)-1]) != "" {
		if len(entries) == 0 || entries[len(entries)-1].Kind != kind {
			lines = append(lines, "")
			at = len(lines)
		}
	}
	lines = slices.Insert(lines, at, line)
	return strings.Join(lines, "\n") + "\n", true, nil
}

// RemoveFromBrewfile removes the entry's lines, and nothing else. The bool is
// false when the file doesn't list it.
func RemoveFromBrewfile(text, kind, name string) (string, bool) {
	lines := splitBrewfileLines(text)
	entries := ParseBrewfile(text)
	removed := false
	for _, e := range slices.Backward(entries) {
		if e.Kind == kind && sameBrewfileName(e.Name, name) {
			lines = slices.Delete(lines, e.Start, e.End+1)
			removed = true
		}
	}
	if !removed {
		return text, false
	}
	if len(lines) == 0 {
		return "", true
	}
	return strings.Join(lines, "\n") + "\n", true
}

// BrewfileHas reports whether the entries list the package.
func BrewfileHas(entries []BrewfileEntry, name string, isCask bool) bool {
	kind := BrewfileKind(isCask)
	return slices.ContainsFunc(entries, func(e BrewfileEntry) bool { return e.Kind == kind && sameBrewfileName(e.Name, name) })
}

// DefaultBrewfilePath is the Brewfile mead keeps when you haven't chosen one.
// It follows `brew bundle --global`: $HOMEBREW_BUNDLE_FILE, then
// $HOMEBREW_BUNDLE_FILE_GLOBAL, then ${XDG_CONFIG_HOME}/homebrew/Brewfile,
// ~/.homebrew/Brewfile and ~/.Brewfile, taking the first that exists and
// otherwise the one brew would create.
func DefaultBrewfilePath(getenv func(string) string, home string, exists func(string) bool) string {
	for _, v := range []string{"HOMEBREW_BUNDLE_FILE", "HOMEBREW_BUNDLE_FILE_GLOBAL"} {
		if p := strings.TrimSpace(getenv(v)); p != "" {
			return expandHome(p, home)
		}
	}
	var candidates []string
	if xdg := getenv("XDG_CONFIG_HOME"); xdg != "" {
		candidates = append(candidates, filepath.Join(xdg, "homebrew", "Brewfile"))
	}
	candidates = append(candidates, filepath.Join(home, ".homebrew", "Brewfile"), filepath.Join(home, ".Brewfile"))
	for _, c := range candidates {
		if exists(c) {
			return c
		}
	}
	if getenv("XDG_CONFIG_HOME") != "" {
		return candidates[0]
	}
	return filepath.Join(home, ".Brewfile")
}

func expandHome(p, home string) string {
	if p == "~" {
		return home
	}
	if rest, ok := strings.CutPrefix(p, "~/"); ok {
		return filepath.Join(home, rest)
	}
	return p
}

// WriteBrewfileAtomic writes the file through a temporary file in the same
// folder, then renames it into place, so a crash never leaves half a Brewfile.
// A symlinked Brewfile (as dotfile managers make) keeps its link, and the
// file keeps its permissions. A link that points nowhere is refused, because
// writing would either replace the link or create a file somewhere the user
// can't see.
func WriteBrewfileAtomic(file, content string) error {
	if info, err := os.Lstat(file); err == nil && info.Mode()&os.ModeSymlink != 0 {
		real, err := filepath.EvalSymlinks(file)
		if err != nil {
			return fmt.Errorf("%s is a link to a file that isn't there, so mead won't write it", file)
		}
		file = real
	}
	mode := os.FileMode(0o644)
	if st, err := os.Stat(file); err == nil {
		mode = st.Mode().Perm()
	}
	tmp, err := os.CreateTemp(filepath.Dir(file), ".Brewfile-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.WriteString(content); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Chmod(mode); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), file)
}
