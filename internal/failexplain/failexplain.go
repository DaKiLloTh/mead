// Package failexplain turns the last lines of a failed Homebrew job into a
// plain explanation: what went wrong, the likely cause and a next step the
// user chooses. It is a small local table of patterns matched against what
// brew really prints. It needs no network and no assistant, reads nothing but
// the text it is given, and runs nothing.
//
// The job console, the failed toast and Meadow's job_log tool all use this one
// table. The English sentences here are for Meadow; the app shows its own
// translation of each Kind (frontend/src/locales, "failExplain").
package failexplain

import (
	"regexp"
	"strings"
)

// Kind names one known failure.
type Kind string

const (
	AppManagement    Kind = "appManagement"
	GroupLookup      Kind = "groupLookup"
	ExternalPrefix   Kind = "externalPrefix"
	Sandbox          Kind = "sandbox"
	DiskFull         Kind = "diskFull"
	RateLimit        Kind = "rateLimit"
	Checksum         Kind = "checksum"
	Locked           Kind = "locked"
	Conflict         Kind = "conflict"
	AppExists        Kind = "appExists"
	AlreadyInstalled Kind = "alreadyInstalled"
	NotFound         Kind = "notFound"
	UntrustedTap     Kind = "untrustedTap"
	Offline          Kind = "offline"
	BuildTools       Kind = "buildTools"
)

// Action is what the card offers besides copying a command. The app decides how
// to carry each one out; none of them runs anything by itself.
type Action string

const (
	// ActionNone offers nothing extra.
	ActionNone Action = ""
	// ActionOpenPrivacy opens System Settings at Privacy & Security > App Management.
	ActionOpenPrivacy Action = "openPrivacy"
	// ActionOpenMaintenance goes to Maintenance, to free space.
	ActionOpenMaintenance Action = "openMaintenance"
	// ActionOpenGitHubToken goes to Settings, where the optional GitHub token is.
	ActionOpenGitHubToken Action = "openGitHubToken"
	// ActionOpenTrust goes to Security > Trust.
	ActionOpenTrust Action = "openTrust"
)

// Explanation is what went wrong with one failed job.
type Explanation struct {
	Kind Kind `json:"kind"`
	// Summary says what went wrong in one plain sentence (English).
	Summary string `json:"summary"`
	// Cause is the likely reason (English).
	Cause string `json:"cause"`
	// NextStep says what to do about it (English).
	NextStep string `json:"nextStep"`
	// Action is a button the card offers, or empty.
	Action Action `json:"action,omitempty"`
	// Command is a command to copy and run in Terminal. mead never runs it.
	Command string `json:"command,omitempty"`
	// Retry says running the same job again is a sensible next step once the
	// cause is dealt with. The app re-queues it through the usual confirm.
	Retry bool `json:"retry,omitempty"`
	// Params are the names and numbers the sentences mention, such as the
	// tap, the app, or how long to wait.
	Params map[string]string `json:"params,omitempty"`
	// FreeBytes is the free space on the disk, for DiskFull. The app fills it in.
	FreeBytes int64 `json:"freeBytes,omitempty"`
}

// MaxLines is how many trailing lines Explain reads.
const MaxLines = 200

var ansi = regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)`)

// rule is one pattern and what it means. match returns nil when the text isn't
// this failure, so a rule can look for more than one thing.
type rule struct {
	kind  Kind
	match func(text string) *Explanation
}

func has(text string, subs ...string) bool {
	for _, s := range subs {
		if strings.Contains(text, s) {
			return true
		}
	}
	return false
}

func first(re *regexp.Regexp, text string) string {
	if m := re.FindStringSubmatch(text); len(m) > 1 {
		return strings.TrimSpace(m[1])
	}
	return ""
}

// shellQuote makes s one safe word for a shell, or reports false if it can't
// be done without surprises (a newline or NUL).
func shellQuote(s string) (string, bool) {
	if s == "" || strings.ContainsAny(s, "\n\r\x00") {
		return "", false
	}
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'", true
}

var (
	untrustedRe = regexp.MustCompile(`from untrusted tap ([\w.-]+/[\w-]+(?:\.[\w-]+)*)`)
	appRe       = regexp.MustCompile(`'([^']+\.app)'`)
	appPathRe   = regexp.MustCompile(`(/Applications/[^\n:]*?\.app)`)
	waitRe      = regexp.MustCompile(`Try again in ([^\n]+?)(?:, or:|\.|$)`)
	fileRe      = regexp.MustCompile(`(?m)^\s*File: (\S.*)$`)
	unlinkRe    = regexp.MustCompile(`(?m)^\s*(brew unlink [\w@+./ -]+)$`)
	existingRe  = regexp.MustCompile(`already an App at '([^']+)'`)
	caskTokenRe = regexp.MustCompile(`(?m)^==> (?:Installing|Upgrading|Reinstalling) (?:Cask )?([a-z0-9@._+-]+)\s*$`)
	notFoundRe  = regexp.MustCompile(`(?m)^Error: No (?:available )?(?:formulae or casks|formulae|casks|formula|cask)(?: found for| with the name) "?([^\s".]+)`)
	installedRe = regexp.MustCompile(`(?m)^(?:Warning|Error): ([\w@+./-]+) [^\n]*? is already installed`)
	lockedPath  = regexp.MustCompile("has already locked ([^\\n.]+)")
)

// rules are tried in order and the first match wins, so the specific ones come first.
var rules = []rule{
	{UntrustedTap, func(t string) *Explanation {
		tap := first(untrustedRe, t)
		if tap == "" {
			return nil
		}
		return &Explanation{
			Kind:     UntrustedTap,
			Summary:  "Homebrew would not load this package because its tap, " + tap + ", is not trusted.",
			Cause:    "Homebrew 7 only runs code from taps you have trusted.",
			NextStep: "Open Security, then Trust, check the tap, and trust it if you want it.",
			Action:   ActionOpenTrust,
			Params:   map[string]string{"tap": tap},
		}
	}},
	{AppManagement, func(t string) *Explanation {
		blocked := has(t, "App Management permissions") ||
			(has(t, "Operation not permitted") && (has(t, "/Applications/") || has(t, ".app")))
		if !blocked {
			return nil
		}
		app := first(appPathRe, t)
		if app == "" {
			app = first(appRe, t)
		}
		p := map[string]string{}
		if app != "" {
			p["app"] = app
		}
		return &Explanation{
			Kind:     AppManagement,
			Summary:  "macOS stopped Homebrew from changing an app in /Applications.",
			Cause:    "App Management in Privacy & Security blocks any program that changes another app unless you allow it. This also happens with sudo.",
			NextStep: "Turn on App Management for mead (and your terminal, if you also use brew there) in System Settings, then try again.",
			Action:   ActionOpenPrivacy, Retry: true, Params: p,
		}
	}},
	{GroupLookup, func(t string) *Explanation {
		if !has(t, "can't find group for") {
			return nil
		}
		return &Explanation{
			Kind:     GroupLookup,
			Summary:  "Homebrew could not look up your Mac account's group.",
			Cause:    "This happens on accounts bound to Active Directory and on mobile accounts, in some Homebrew 7 versions (Homebrew/brew#24140).",
			NextStep: "Update Homebrew in Terminal, which brings in the fix, then try again.",
			Command:  "brew update",
		}
	}},
	{ExternalPrefix, func(t string) *Explanation {
		if !has(t, "files are not readable inside the macOS sandbox") {
			return nil
		}
		return &Explanation{
			Kind:     ExternalPrefix,
			Summary:  "Homebrew cannot read its own files inside the macOS sandbox.",
			Cause:    "Homebrew's prefix is on an external or network drive, or in a protected folder, which macOS blocks for sandboxed installs (Homebrew/brew#24772).",
			NextStep: "Check where Homebrew lives. Installs need it on the internal disk, outside Desktop, Documents and Downloads.",
			Command:  "brew --prefix",
		}
	}},
	{Sandbox, func(t string) *Explanation {
		if !has(t, "OSStatus -26276", "sandbox-exec", "deny(1) mach-lookup") {
			return nil
		}
		return &Explanation{
			Kind:     Sandbox,
			Summary:  "The build sandbox stopped Homebrew from finishing this.",
			Cause:    "Some Homebrew 7 versions on macOS 27 block things a build needs, such as the system's certificate check (Homebrew/brew#24124, #24235).",
			NextStep: "Update Homebrew in Terminal, which may include the fix, then try again.",
			Command:  "brew update",
		}
	}},
	{DiskFull, func(t string) *Explanation {
		if !has(t, "No space left on device", "Not enough disk space", "enough free disk space") {
			return nil
		}
		return &Explanation{
			Kind:     DiskFull,
			Summary:  "The disk is full.",
			Cause:    "Homebrew ran out of room to download or unpack this package.",
			NextStep: "Free some space (Maintenance can clear Homebrew's cache and old versions), then try again.",
			Action:   ActionOpenMaintenance, Retry: true,
		}
	}},
	{RateLimit, func(t string) *Explanation {
		if !has(t, "Rate limit exceeded", "API rate limit exceeded") {
			return nil
		}
		p := map[string]string{}
		if w := first(waitRe, t); w != "" {
			p["wait"] = w
		}
		return &Explanation{
			Kind:     RateLimit,
			Summary:  "GitHub says Homebrew has asked for too much too quickly.",
			Cause:    "GitHub limits requests that don't carry a login, per address, per hour.",
			NextStep: "Wait a little, then try again. Adding a GitHub token in Settings raises the limit.",
			Action:   ActionOpenGitHubToken, Retry: true, Params: p,
		}
	}},
	{Checksum, func(t string) *Explanation {
		if !has(t, "SHA-256 mismatch", "SHA256 mismatch") {
			return nil
		}
		p := map[string]string{}
		e := &Explanation{
			Kind:     Checksum,
			Summary:  "The downloaded file is not the one Homebrew expected.",
			Cause:    "The download was cut short or damaged, or the server sent a web page instead of the file.",
			NextStep: "Delete the bad download, then try again. If it keeps happening, the package may have changed upstream and its tap needs an update.",
			Retry:    true, Params: p,
		}
		if f := first(fileRe, t); f != "" {
			if q, ok := shellQuote(f); ok {
				e.Command = "rm " + q
				p["file"] = f
			}
		}
		return e
	}},
	{Locked, func(t string) *Explanation {
		if !has(t, "has already locked") {
			return nil
		}
		p := map[string]string{}
		if f := first(lockedPath, t); f != "" {
			p["path"] = f
		}
		return &Explanation{
			Kind:     Locked,
			Summary:  "Another Homebrew command is already running.",
			Cause:    "Homebrew lets only one command change a package at a time.",
			NextStep: "Wait for the other command to finish (or stop it in Terminal), then try again.",
			Command:  "ps aux | grep '[b]rew'",
			Retry:    true, Params: p,
		}
	}},
	{Conflict, func(t string) *Explanation {
		if !has(t, "conflicting formulae are installed") {
			return nil
		}
		e := &Explanation{
			Kind:     Conflict,
			Summary:  "This package conflicts with one that is already installed.",
			Cause:    "Both want to provide the same files.",
			NextStep: "Unlink the other one, then try again. You can link it again afterwards.",
		}
		if c := first(unlinkRe, t); c != "" {
			e.Command = strings.Join(strings.Fields(c), " ")
		}
		return e
	}},
	{AppExists, func(t string) *Explanation {
		app := first(existingRe, t)
		if app == "" {
			return nil
		}
		e := &Explanation{
			Kind:     AppExists,
			Summary:  "An app with the same name is already in /Applications.",
			Cause:    "Homebrew did not install it, so it will not replace it.",
			NextStep: "Move the existing app to the Trash if you want Homebrew to manage it, then try again. Or let Homebrew overwrite it with --force.",
			Params:   map[string]string{"app": app},
		}
		if tok := first(caskTokenRe, t); tok != "" {
			e.Command = "brew install --cask --force " + tok
			e.Params["name"] = tok
		}
		return e
	}},
	{NotFound, func(t string) *Explanation {
		name := first(notFoundRe, t)
		if name == "" {
			return nil
		}
		return &Explanation{
			Kind:     NotFound,
			Summary:  "Homebrew has nothing called " + name + ".",
			Cause:    "The name may be misspelled, or it lives in a tap you haven't added.",
			NextStep: "Search for it, and add its tap if it comes from one.",
			Command:  "brew search " + name,
			Params:   map[string]string{"name": name},
		}
	}},
	{Offline, func(t string) *Explanation {
		if !has(t, "Could not resolve host", "curl: (6)", "curl: (7)", "curl: (28)", "Failed to connect to",
			"Network is unreachable", "Operation timed out", "Internet connection appears to be offline",
			"SSL connect error", "Couldn't connect to server") {
			return nil
		}
		return &Explanation{
			Kind:     Offline,
			Summary:  "Homebrew could not reach the server.",
			Cause:    "The Mac is offline, a VPN or proxy is in the way, or the server is down.",
			NextStep: "Check the connection, then try again.",
			Command:  "curl -I https://formulae.brew.sh",
			Retry:    true,
		}
	}},
	{BuildTools, func(t string) *Explanation {
		if !has(t, "xcode-select --install", "Command Line Tools") || !has(t, "must be built from source", "Xcode", "CLT") {
			return nil
		}
		return &Explanation{
			Kind:     BuildTools,
			Summary:  "This package has to be built from source, and the Mac has no build tools.",
			Cause:    "No pre-built version exists for this macOS, and Apple's Command Line Tools are missing or out of date.",
			NextStep: "Install the Command Line Tools in Terminal, then try again.",
			Command:  "xcode-select --install",
			Retry:    true,
		}
	}},
	{AlreadyInstalled, func(t string) *Explanation {
		name := first(installedRe, t)
		if name == "" {
			return nil
		}
		return &Explanation{
			Kind:     AlreadyInstalled,
			Summary:  name + " is already installed.",
			Cause:    "There was nothing to install.",
			NextStep: "To install it again from scratch, reinstall it. To get a newer version, upgrade it.",
			Command:  "brew reinstall " + name,
			Params:   map[string]string{"name": name},
		}
	}},
}

// Kinds lists every kind Explain can return, so a test can check each has its
// translated sentences.
func Kinds() []Kind {
	out := make([]Kind, len(rules))
	for i, r := range rules {
		out[i] = r.kind
	}
	return out
}

// Explain reads the last lines a failed job printed and says what went wrong,
// or returns nil when it doesn't recognise the failure. A job that was stopped
// on purpose (killed or interrupted) is never explained.
func Explain(exitCode int, errText string, lines []string) *Explanation {
	if has(errText, "signal: killed", "signal: terminated", "signal: interrupt") || exitCode == 130 {
		return nil
	}
	if len(lines) > MaxLines {
		lines = lines[len(lines)-MaxLines:]
	}
	clean := make([]string, 0, len(lines))
	for _, l := range lines {
		clean = append(clean, strings.TrimRight(ansi.ReplaceAllString(l, ""), " \r"))
	}
	text := strings.Join(clean, "\n")
	if strings.TrimSpace(text) == "" {
		return nil
	}
	for _, r := range rules {
		if e := r.match(text); e != nil {
			return e
		}
	}
	return nil
}
