package mcpserver

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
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
	reported = strings.TrimSpace(reported)
	if len(reported) > 40 {
		reported = reported[:40]
	}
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
