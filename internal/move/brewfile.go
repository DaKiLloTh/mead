package move

import (
	"fmt"
	"regexp"
	"strings"

	"mead/internal/brew"
)

// A Brewfile is Ruby, and `brew bundle` runs it. A bundle comes from a file
// someone may have changed, so mead only accepts a Brewfile whose every line
// is blank, a comment, or one package line with plain values. Anything else,
// such as a call to system or a "#{...}" inside a string, makes the whole
// bundle unusable. Nothing is cleaned up: a bundle with such a line is
// refused, not repaired.
const (
	str    = "\"[^\"\\\\#$`\\x00-\\x1f]*\""
	scalar = `(?:true|false|nil|:[A-Za-z_]+|-?\d+|` + str + `)`
	key    = `[A-Za-z_]+:`
	arr    = `\[\s*(?:` + scalar + `(?:\s*,\s*` + scalar + `)*)?\s*\]`
	hash   = `\{\s*(?:` + key + `\s*` + scalar + `(?:\s*,\s*` + key + `\s*` + scalar + `)*)?\s*\}`
	value  = `(?:` + scalar + `|` + arr + `|` + hash + `)`
	opts   = `(?:\s*,\s*(?:` + key + `\s*` + value + `|` + scalar + `))*`
	kinds  = `(?:tap|brew|cask|mas|vscode|whalebrew|go|cargo|uv|npm|krew|flatpak|winget)`
)

var (
	entryLine   = regexp.MustCompile(`^` + kinds + `\s+` + str + opts + `\s*(?:#.*)?$`)
	maxLines    = 5000
	maxLineSize = 1000
)

// CheckBrewfile refuses a Brewfile that holds anything but package lines.
func CheckBrewfile(text string) error {
	if strings.ContainsRune(text, 0) {
		return fmt.Errorf("the bundle's Brewfile isn't text")
	}
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	if len(lines) > maxLines {
		return fmt.Errorf("the bundle's Brewfile has more than %d lines", maxLines)
	}
	for i, raw := range lines {
		line := strings.TrimSpace(raw)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if len(line) > maxLineSize || !entryLine.MatchString(line) {
			return fmt.Errorf("the bundle's Brewfile isn't safe to run: line %d isn't a plain package line", i+1)
		}
		// The entry pattern allows a trailing comment. A "#" before the
		// entry's closing quote can't happen, since strings refuse it.
		if _, ok := nameOf(line); !ok {
			return fmt.Errorf("the bundle's Brewfile isn't safe to run: line %d has no usable name", i+1)
		}
	}
	return nil
}

// nameOf is the first quoted value of an entry line.
func nameOf(line string) (string, bool) {
	e := brew.ParseBrewfile(line)
	if len(e) != 1 {
		return "", false
	}
	return e[0].Name, true
}

func validName(name string) bool { return brew.ValidName(name) == nil }
