// Package dryrun lets a test build run without changing anything. With
// MEAD_DRY_RUN=1 set, every command that would change Homebrew, the App
// Store, a service or the Mac is logged and reported as a success instead of
// being run. Commands that only read still run.
//
// Only the server build (build tag "server") and go test honour the variable.
// The shipped app ignores it, so nobody can switch real changes off by
// accident, and nothing in the app's behaviour depends on it.
package dryrun

import (
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Env is the environment variable that turns dry run on.
const Env = "MEAD_DRY_RUN"

// Honoured reports whether this build reads test-only environment variables
// such as MEAD_DRY_RUN: the server build and go test do, the shipped app does not.
func Honoured() bool { return honoured() }

// Enabled reports whether changing commands should be skipped.
func Enabled() bool {
	if !honoured() {
		return false
	}
	switch strings.ToLower(os.Getenv(Env)) {
	case "1", "true", "yes", "on":
		return true
	}
	return false
}

// HoldEnv is the environment variable that makes a skipped job take this many
// milliseconds, as a real one would. With it set, a test can see jobs queue up
// behind each other, which instant jobs never do.
const HoldEnv = "MEAD_DRY_RUN_HOLD_MS"

// Hold is how long a skipped job should stay running, or zero.
func Hold() time.Duration {
	if !Enabled() {
		return 0
	}
	ms, err := strconv.Atoi(os.Getenv(HoldEnv))
	if err != nil || ms < 0 {
		return 0
	}
	return time.Duration(ms) * time.Millisecond
}

// Message is the line shown in a job's output for a skipped command.
func Message(what string) string { return "dry run: would " + what }

// Skip reports whether the change described by what should be skipped, and
// logs it when so. Use it before writing a file or any other direct change:
//
//	if dryrun.Skip("write " + path) { return nil }
func Skip(what string) bool {
	if !Enabled() {
		return false
	}
	log.Println(Message(what))
	return true
}

// Command describes a command line for a message.
func Command(path string, args []string) string {
	return "run " + strings.Join(append([]string{filepath.Base(path)}, args...), " ")
}

// Changes reports whether running the binary at path with args would change
// anything, so a caller that only has a path and arguments can decide.
func Changes(path string, args []string) bool {
	switch filepath.Base(path) {
	case "brew":
		return BrewChanges(args)
	case "mas":
		return MasChanges(args)
	case "osascript", "launchctl", "sudo", "rm":
		return true
	case "xattr", "tmutil":
		return SystemChanges(filepath.Base(path), args)
	}
	return false
}

// brewChanging are the brew commands that change something whatever follows.
var brewChanging = map[string]bool{
	"install": true, "uninstall": true, "remove": true, "rm": true, "reinstall": true,
	"upgrade": true, "update": true, "update-reset": true, "pin": true, "unpin": true,
	"link": true, "ln": true, "unlink": true, "migrate": true, "untap": true,
	"cleanup": true, "autoremove": true, "postinstall": true, "trust": true,
	"untrust": true, "analytics": true, "tap-new": true, "create": true,
	"developer": true, "vendor-install": true, "setup": true,
	// exec installs the formula first when it isn't installed.
	"exec": true, "x": true,
	// These link Homebrew's versions into the version managers' folders.
	"nodenv-sync": true, "pyenv-sync": true, "rbenv-sync": true,
}

// BrewChanges reports whether a brew command line would change anything.
// A --dry-run or -n flag makes any command read only.
func BrewChanges(args []string) bool {
	pos := positional(args)
	if len(pos) == 0 {
		return false
	}
	if hasAny(args, "--dry-run", "-n") {
		return false
	}
	switch pos[0] {
	case "trust":
		// `brew trust --json=v1` only lists what's trusted.
		// Anything that names something to trust changes it.
		return !(hasPrefix(args, "--json") && len(pos) == 1 &&
			!hasAny(args, "--tap", "--taps", "--formula", "--formulae", "--cask", "--casks", "--command", "--commands"))
	case "tap":
		return len(pos) > 1 || hasAny(args, "--repair")
	case "analytics":
		return len(pos) > 1 && (pos[1] == "on" || pos[1] == "off" || pos[1] == "regenerate-uuid")
	case "services":
		if len(pos) < 2 {
			return false
		}
		switch pos[1] {
		case "start", "stop", "restart", "kill", "run", "cleanup":
			return true
		}
		return false
	case "bundle":
		if len(pos) < 2 {
			return true // bare `brew bundle` installs
		}
		switch pos[1] {
		case "install":
			return true
		case "cleanup":
			return hasAny(args, "--force", "-f")
		case "dump":
			// --file=- prints to the terminal instead of writing a file.
			return (hasAny(args, "--file") || hasPrefix(args, "--file=")) && !hasAny(args, "--file=-")
		case "add", "remove":
			return true
		}
		return false
	case "developer":
		return len(pos) > 1 && (pos[1] == "on" || pos[1] == "off")
	}
	return brewChanging[pos[0]]
}

// MasChanges reports whether a mas command line would change anything.
func MasChanges(args []string) bool {
	pos := positional(args)
	if len(pos) == 0 {
		return false
	}
	switch pos[0] {
	case "install", "get", "purchase", "upgrade", "update", "uninstall", "lucky", "signout", "reset":
		return true
	}
	return false
}

// SystemChanges reports whether a local system tool run would change the Mac.
func SystemChanges(name string, args []string) bool {
	switch name {
	case "xattr":
		return hasAny(args, "-d", "-c", "-w", "-dr", "-cr", "-rd", "-rc")
	case "tmutil":
		return len(args) > 0 && args[0] != "listlocalsnapshots" && args[0] != "listlocalsnapshotdates" &&
			args[0] != "latestbackup" && args[0] != "destinationinfo" && args[0] != "status"
	}
	return false
}

func positional(args []string) []string {
	var out []string
	for _, a := range args {
		if !strings.HasPrefix(a, "-") {
			out = append(out, a)
		}
	}
	return out
}

func hasAny(args []string, flags ...string) bool {
	for _, a := range args {
		for _, f := range flags {
			if a == f {
				return true
			}
		}
	}
	return false
}

func hasPrefix(args []string, prefix string) bool {
	for _, a := range args {
		if strings.HasPrefix(a, prefix) {
			return true
		}
	}
	return false
}
