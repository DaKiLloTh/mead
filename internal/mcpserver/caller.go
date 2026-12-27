package mcpserver

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"unicode"
)

// appName is the app a program belongs to: Claude for
// /Applications/Claude.app/Contents/MacOS/Claude, or "" outside an app.
func appName(exe string) string {
	before, _, ok := strings.Cut(exe, ".app/")
	if !ok {
		return ""
	}
	return filepath.Base(before)
}

// parentOf reads one line of `ps -o ppid=,comm=`.
func parentOf(psLine string) (ppid int, exe string) {
	fields := strings.Fields(psLine)
	if len(fields) < 2 {
		return 0, ""
	}
	ppid, _ = strconv.Atoi(fields[0])
	return ppid, strings.Join(fields[1:], " ")
}

// processLine is `ps -o ppid=,comm= -p pid`. A variable for tests.
var processLine = func(pid int) string {
	out, _ := exec.Command("/bin/ps", "-o", "ppid=,comm=", "-p", strconv.Itoa(pid)).Output()
	return strings.TrimSpace(string(out))
}

// CallerName names who started this MCP server, for the approval prompt and
// History. It's the program that started it (its app, if it's inside one),
// from the operating system, with the name the assistant gives itself, which
// it could make up, in brackets after it.
func CallerName(reported string) string {
	return callerName(os.Getppid(), reported)
}

func callerName(parent int, reported string) string {
	_, exe := parentOf(processLine(parent))
	label := appName(exe)
	if label == "" && exe != "" {
		label = filepath.Base(exe)
	}
	reported = cleanClientName(reported)
	label = cleanClientName(label)
	switch {
	case label == "" && reported == "":
		return "an AI assistant"
	case label == "":
		return reported
	case reported == "" || strings.EqualFold(reported, label):
		return label
	}
	return label + " (" + reported + ")"
}

// cleanClientName makes a name an assistant gave itself safe to show in a
// prompt: no control characters or line breaks, no invisible or direction
// changing characters (which can reorder or hide text), and at most 40
// characters.
func cleanClientName(s string) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || unicode.Is(unicode.Zl, r) || unicode.Is(unicode.Zp, r) {
			return -1
		}
		return r
	}, s)
	s = strings.TrimSpace(s)
	if r := []rune(s); len(r) > 40 {
		s = strings.TrimSpace(string(r[:40]))
	}
	return s
}
