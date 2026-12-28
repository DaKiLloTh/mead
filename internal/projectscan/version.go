package projectscan

import (
	"strconv"
	"strings"
)

// spec is one clause of a version a project asks for.
type spec struct {
	// op is "" for a pin ("22", "3.12.1"), ">=" for a minimum, "^" or "~" for npm ranges.
	op string
	// parts are the numbers written, such as [3 12] for 3.12.
	parts []int
	// any means no particular version: lts/*, latest, stable, *.
	any bool
}

// versionWords are the words a version may hold: channels and "x" ranges.
var versionWords = map[string]bool{"latest": true, "stable": true, "nightly": true, "beta": true, "system": true, "current": true, "node": true, "lts": true}

// cleanVersion trims what a file says about a version to something safe to
// show and compare. It returns "" for anything that isn't a version.
func cleanVersion(s string) string {
	s = strings.TrimSpace(s)
	s = strings.Trim(s, `"'`)
	s = strings.TrimPrefix(s, "ruby-")
	s = strings.TrimPrefix(s, "go")
	if len(s) > 0 && s[0] == 'v' && len(s) > 1 && s[1] >= '0' && s[1] <= '9' {
		s = s[1:]
	}
	if s == "" || len(s) > 40 {
		return ""
	}
	if strings.HasPrefix(s, "lts") {
		return "lts"
	}
	// Words other than the few that name a channel aren't versions.
	run := 0
	for i, r := range s + " " {
		if r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' {
			run++
			continue
		}
		if run > 1 {
			word := strings.ToLower(s[i-run : i])
			if !versionWords[word] {
				return ""
			}
		}
		run = 0
	}
	for _, r := range s {
		switch {
		case r >= '0' && r <= '9', r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z':
		case strings.ContainsRune(".,<>=~^*|+-_/ ", r):
		default:
			return ""
		}
	}
	return s
}

// parseSpecs reads a version as the clauses it could be met by: ">=20 || ^22" is two.
func parseSpecs(s string) []spec {
	s = strings.TrimSpace(s)
	var out []spec
	for _, clause := range strings.Split(s, "||") {
		out = append(out, parseSpec(clause))
	}
	return out
}

func parseSpec(s string) spec {
	s = strings.TrimSpace(s)
	// ">=3.11,<4" and ">=20 <23" ask for their first part.
	s = strings.NewReplacer(">= ", ">=", "^ ", "^", "~ ", "~", "~= ", "~=").Replace(s)
	if f := strings.Fields(strings.ReplaceAll(s, ",", " ")); len(f) > 0 {
		s = f[0]
	}
	if s == "" || s == "*" || s == "x" || strings.HasPrefix(s, "lts") || s == "latest" || s == "stable" || s == "node" || s == "current" {
		return spec{any: true}
	}
	var sp spec
	for _, op := range []string{">=", "^", "~=", "~", "=="} {
		if strings.HasPrefix(s, op) {
			sp.op = op
			s = strings.TrimSpace(strings.TrimPrefix(s, op))
			break
		}
	}
	switch sp.op {
	case "~=":
		sp.op = "~"
	case "==":
		sp.op = ""
	}
	s = strings.TrimPrefix(s, "v")
	for _, field := range strings.Split(s, ".") {
		field = strings.TrimSuffix(strings.TrimSuffix(field, "x"), "*")
		n, err := strconv.Atoi(field)
		if err != nil {
			break
		}
		sp.parts = append(sp.parts, n)
	}
	if len(sp.parts) == 0 {
		return spec{any: true}
	}
	return sp
}

// versionNumbers reads the leading numbers of an installed version such as "22.14.0_1".
func versionNumbers(v string) []int {
	var out []int
	for _, field := range strings.Split(v, ".") {
		n := 0
		digits := 0
		for _, r := range field {
			if r < '0' || r > '9' {
				break
			}
			n = n*10 + int(r-'0')
			digits++
		}
		if digits == 0 {
			break
		}
		out = append(out, n)
		if digits < len(field) {
			break
		}
	}
	return out
}

func compare(a, b []int) int {
	for i := 0; i < max(len(a), len(b)); i++ {
		var x, y int
		if i < len(a) {
			x = a[i]
		}
		if i < len(b) {
			y = b[i]
		}
		switch {
		case x < y:
			return -1
		case x > y:
			return 1
		}
	}
	return 0
}

// pinOf is the numbers a pin or range fixes for a tool whose formulae are named in style st:
// [22] for node, [3 12] for python. It is nil for a minimum or no version.
func (sp spec) pinOf(st style) []int {
	if sp.any || len(sp.parts) == 0 {
		return nil
	}
	op := sp.op
	if op == "^" && st != styleMajor {
		op = ">="
	}
	if op == ">=" {
		return nil
	}
	switch st {
	case styleMajor:
		return sp.parts[:1]
	case styleMinor:
		if len(sp.parts) >= 2 {
			return sp.parts[:2]
		}
	}
	return nil
}

// minOf is the lowest version a minimum asks for, or nil.
func (sp spec) minOf(st style) []int {
	if sp.any || len(sp.parts) == 0 {
		return nil
	}
	if sp.op == ">=" || (sp.op == "^" && st != styleMajor) {
		return sp.parts
	}
	// A pin on a tool with one formula (go 1.22) is a minimum too.
	if st == styleNone && sp.op == "" {
		return sp.parts
	}
	if st == styleMinor && sp.op == "" && len(sp.parts) < 2 {
		return sp.parts
	}
	return nil
}

// met reports whether an installed version satisfies the clause.
func (sp spec) met(installed []int, st style) bool {
	if sp.any {
		return len(installed) > 0
	}
	if pin := sp.pinOf(st); pin != nil {
		return len(installed) >= len(pin) && compare(installed[:len(pin)], pin) == 0
	}
	if m := sp.minOf(st); m != nil {
		return compare(installed, m) >= 0
	}
	// A shape this doesn't know how to compare: say it isn't met.
	return false
}

func joinParts(p []int) string {
	s := make([]string, len(p))
	for i, n := range p {
		s[i] = strconv.Itoa(n)
	}
	return strings.Join(s, ".")
}
