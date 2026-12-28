package brew

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"mead/internal/dryrun"
)

// BrewfileEntry is one entry of a Brewfile: a tap, brew, cask, mas, vscode or
// other line. A line that carries on over several lines is one entry.
type BrewfileEntry struct {
	Kind string `json:"kind"`
	Name string `json:"name"`
	// Start and End are the entry's first and last line, counting from 0.
	Start int `json:"-"`
	End   int `json:"-"`
	// Unclear is true when the entry's last line couldn't be found, such as
	// a bracket that never closes. mead won't edit a file with one.
	Unclear bool `json:"-"`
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
		e := BrewfileEntry{Kind: m[1], Name: strings.TrimSpace(name), Start: i}
		e.End, e.Unclear = brewfileEntryEnd(lines, i)
		entries = append(entries, e)
		i = e.End
	}
	return entries
}

// brewfileEOL is the line ending the file uses, going by its first line.
func brewfileEOL(text string) string {
	if i := strings.Index(text, "\n"); i > 0 && text[i-1] == '\r' {
		return "\r\n"
	}
	return "\n"
}

func splitBrewfileLines(text string) []string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.TrimSuffix(text, "\n")
	if text == "" {
		return nil
	}
	return strings.Split(text, "\n")
}

// brewfileScan tracks what is still open while an entry's lines are read.
type brewfileScan struct {
	depth int  // brackets and do-blocks that haven't closed
	quote rune // the quote of a string that carries on to the next line
}

// brewfileEntryEnd finds the last line of the entry that starts at line
// start. An entry carries on while a line ends with a comma, or a bracket,
// brace or do-block is still open. The bool is true when the end can't be
// told, such as a string or bracket still open at the end of the file.
func brewfileEntryEnd(lines []string, start int) (int, bool) {
	var st brewfileScan
	for i := start; i < len(lines); i++ {
		comma := st.scan(lines[i])
		if st.quote == 0 && st.depth <= 0 && !comma {
			return i, st.depth < 0
		}
	}
	return len(lines) - 1, true
}

// scan reads one line, skipping strings and comments, and says whether the
// code on it ends with a comma.
func (st *brewfileScan) scan(line string) (endsWithComma bool) {
	rs := []rune(line)
	for i := 0; i < len(rs); i++ {
		r := rs[i]
		if st.quote != 0 {
			switch {
			case r == '\\' && i+1 < len(rs):
				i++
			case r == st.quote:
				st.quote = 0
			}
			endsWithComma = false
			continue
		}
		switch {
		case r == '"' || r == '\'':
			st.quote = r
			endsWithComma = false
		case r == '#':
			return endsWithComma
		case r == '{' || r == '[' || r == '(':
			st.depth++
			endsWithComma = false
		case r == '}' || r == ']' || r == ')':
			st.depth--
			endsWithComma = false
		case r == ',':
			endsWithComma = true
		case r == ' ' || r == '\t':
		case unicode.IsLetter(r) || r == '_':
			j := i
			for j < len(rs) && (unicode.IsLetter(rs[j]) || unicode.IsDigit(rs[j]) || rs[j] == '_' || rs[j] == '?' || rs[j] == '!') {
				j++
			}
			word := string(rs[i:j])
			isKey := j < len(rs) && rs[j] == ':'
			isMethod := i > 0 && (rs[i-1] == '.' || rs[i-1] == ':')
			if !isKey && !isMethod {
				switch word {
				case "do":
					st.depth++
				case "end":
					st.depth--
				}
			}
			i = j - 1
			endsWithComma = false
		default:
			endsWithComma = false
		}
	}
	return endsWithComma
}

// officialPrefixes are the tap prefixes brew accepts but doesn't need.
var officialPrefixes = []string{"homebrew/core/", "homebrew/cask/", "homebrew/homebrew-core/", "homebrew/homebrew-cask/"}

// normalBrewfileName lowercases a name and drops an official tap prefix, so
// "homebrew/core/wget" and "wget" are the same, and "hashicorp/tap/terraform"
// stays apart from a plain "terraform".
func normalBrewfileName(name string) string {
	name = strings.ToLower(strings.TrimSpace(name))
	for _, p := range officialPrefixes {
		if rest, ok := strings.CutPrefix(name, p); ok {
			return rest
		}
	}
	return name
}

// QualifiedName is a package's name as a Brewfile writes it: the short name
// for homebrew's own taps, and tap/name for any other tap.
func QualifiedName(name, tap string) string {
	if tap == "" || tap == "homebrew/core" || tap == "homebrew/cask" || strings.HasPrefix(name, tap+"/") {
		return name
	}
	return tap + "/" + name
}

// sameBrewfileName reports whether a Brewfile entry names the package. Both
// are compared in full: a tap's package only matches the same tap's, and the
// official tap prefixes are optional.
func sameBrewfileName(entry, name string) bool {
	return normalBrewfileName(entry) == normalBrewfileName(name)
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
				return p.IsCask == (e.Kind == "cask") && sameBrewfileName(e.Name, QualifiedName(p.Name, p.Tap))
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
			return e.Kind == kind && sameBrewfileName(e.Name, QualifiedName(p.Name, p.Tap))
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
	if err := checkClear(entries); err != nil {
		return text, false, err
	}
	for _, e := range entries {
		if e.Kind == kind && sameBrewfileName(e.Name, name) {
			return text, false, nil
		}
	}
	eol := brewfileEOL(text)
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
		return strings.Join(lines, eol) + eol, true, nil
	}
	if at == len(lines) && len(lines) > 0 && strings.TrimSpace(lines[len(lines)-1]) != "" {
		if len(entries) == 0 || entries[len(entries)-1].Kind != kind {
			lines = append(lines, "")
			at = len(lines)
		}
	}
	lines = slices.Insert(lines, at, line)
	return strings.Join(lines, eol) + eol, true, nil
}

// checkClear refuses to edit a Brewfile when an entry's end can't be found,
// since cutting a guess could leave a file brew can't read.
func checkClear(entries []BrewfileEntry) error {
	for _, e := range entries {
		if e.Unclear {
			return fmt.Errorf("mead couldn't tell where the %s %q entry ends (line %d), so it left the Brewfile alone", e.Kind, e.Name, e.Start+1)
		}
	}
	return nil
}

// RemoveFromBrewfile removes the lines of the entry for the package, and
// nothing else. The name is matched in full, so "node" leaves "a/b/node"
// alone. The bool is false when the file doesn't list it.
func RemoveFromBrewfile(text, kind, name string) (string, bool, error) {
	lines := splitBrewfileLines(text)
	entries := ParseBrewfile(text)
	if err := checkClear(entries); err != nil {
		return text, false, err
	}
	eol := brewfileEOL(text)
	removed := false
	for _, e := range slices.Backward(entries) {
		if e.Kind == kind && sameBrewfileName(e.Name, name) {
			lines = slices.Delete(lines, e.Start, e.End+1)
			removed = true
		}
	}
	if !removed {
		return text, false, nil
	}
	if len(lines) == 0 {
		return "", true, nil
	}
	return strings.Join(lines, eol) + eol, true, nil
}

// BrewfileHas reports whether the entries list the package.
func BrewfileHas(entries []BrewfileEntry, name string, isCask bool) bool {
	kind := BrewfileKind(isCask)
	return slices.ContainsFunc(entries, func(e BrewfileEntry) bool { return e.Kind == kind && sameBrewfileName(e.Name, name) })
}

// DefaultBrewfilePath is the Brewfile mead keeps when you haven't chosen one.
// It follows `brew bundle --global`: $HOMEBREW_BUNDLE_FILE_GLOBAL, then
// $HOMEBREW_USER_CONFIG_HOME/Brewfile, ${XDG_CONFIG_HOME}/homebrew/Brewfile,
// ~/.homebrew/Brewfile and ~/.Brewfile, taking the first that exists and
// otherwise the one brew would create.
func DefaultBrewfilePath(getenv func(string) string, home string, exists func(string) bool) string {
	// brew --global ignores $HOMEBREW_BUNDLE_FILE (it refuses to run with it
	// set), so mead does too.
	if p := strings.TrimSpace(getenv("HOMEBREW_BUNDLE_FILE_GLOBAL")); p != "" {
		return expandHome(p, home)
	}
	var candidates []string
	if cfg := strings.TrimSpace(getenv("HOMEBREW_USER_CONFIG_HOME")); cfg != "" {
		candidates = append(candidates, filepath.Join(expandHome(cfg, home), "Brewfile"))
	}
	if xdg := getenv("XDG_CONFIG_HOME"); xdg != "" {
		candidates = append(candidates, filepath.Join(xdg, "homebrew", "Brewfile"))
	}
	candidates = append(candidates, filepath.Join(home, ".homebrew", "Brewfile"), filepath.Join(home, ".Brewfile"))
	for _, c := range candidates {
		if exists(c) {
			return c
		}
	}
	if getenv("HOMEBREW_USER_CONFIG_HOME") != "" || getenv("XDG_CONFIG_HOME") != "" {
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
	if dryrun.Skip("write " + file) {
		return nil
	}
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

// NormalBrewfileName is a Brewfile name in the form two names are compared in:
// lowercase, without an official tap prefix.
func NormalBrewfileName(name string) string { return normalBrewfileName(name) }
