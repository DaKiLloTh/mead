// Package diagnostics writes the plain-text block Homebrew's bug report form
// asks for: brew config, brew doctor, the failing command and its output.
//
// It is built on this Mac from read-only commands and what mead already holds
// in memory. Nothing is sent anywhere: the user reads it in a preview, copies
// it and pastes it where they choose. The whole text goes through the
// redactor last, so a name, a home folder, an email address or a token in any
// part of it is removed before the user sees it.
package diagnostics

import (
	"fmt"
	"strings"

	"mead/internal/redact"
	"mead/internal/setupcheck"
)

// IssueURL is Homebrew's issue form. mead only opens it in the browser.
const IssueURL = "https://github.com/Homebrew/brew/issues/new/choose"

// MaxJobLines is how many of a failed job's last lines go in.
const MaxJobLines = 200

// Doctor is a brew doctor run mead remembers from this session.
type Doctor struct {
	// At is when it ran, in RFC 3339.
	At string
	// Warnings are Homebrew's own texts. None means "Your system is ready to brew."
	Warnings []string
	// Err is why it couldn't run, when it couldn't.
	Err string
}

// Job is a finished job that failed.
type Job struct {
	Title    string
	Command  string
	Status   string
	ExitCode int
	Error    string
	Output   []string
	Trimmed  bool
}

// Input is everything the text is made of.
type Input struct {
	MeadVersion string
	// MacOS is the macOS version, Arch the architecture ("arm64" or
	// "x86_64"), Chip the processor's name and Rosetta says whether mead
	// itself runs under Rosetta 2.
	MacOS, Arch, Chip string
	Rosetta           bool
	// BrewVersion is `brew --version`, BrewConfig is `brew config`. A command
	// that failed leaves its text empty and puts the reason in ...Err.
	BrewVersion, BrewVersionErr string
	BrewConfig, BrewConfigErr   string
	// Doctor is nil when brew doctor hasn't run in this session.
	Doctor *Doctor
	// Setup is mead's own setup checks, or nil.
	Setup *setupcheck.Report
	// Job is the failed job, or nil.
	Job *Job
}

// Build writes the text and removes what identifies the user.
func Build(in Input, r redact.Redactor) string {
	var b strings.Builder
	b.WriteString("Made by mead on this Mac. Nothing was sent anywhere.\n\n")

	b.WriteString("### System\n")
	fmt.Fprintf(&b, "mead: %s\n", orUnknown(in.MeadVersion))
	mac := orUnknown(in.MacOS)
	if in.Arch != "" {
		mac += " (" + in.Arch + ")"
	}
	fmt.Fprintf(&b, "macOS: %s\n", mac)
	if in.Chip != "" {
		fmt.Fprintf(&b, "Chip: %s\n", in.Chip)
	}
	fmt.Fprintf(&b, "Rosetta 2: %s\n", map[bool]string{true: "mead runs under Rosetta", false: "no"}[in.Rosetta])
	section(&b, "Homebrew", in.BrewVersion, in.BrewVersionErr)

	section(&b, "brew config", in.BrewConfig, in.BrewConfigErr)

	b.WriteString("\n### brew doctor\n")
	switch d := in.Doctor; {
	case d == nil:
		b.WriteString("Not run in this session. Run it from Maintenance > Doctor in mead, or run `brew doctor` in Terminal, then copy this again.\n")
	case d.Err != "":
		fmt.Fprintf(&b, "Ran at %s but couldn't finish: %s\n", d.At, d.Err)
	case len(d.Warnings) == 0:
		fmt.Fprintf(&b, "Ran at %s: Your system is ready to brew.\n", d.At)
	default:
		fmt.Fprintf(&b, "Ran at %s: %d warning(s).\n", d.At, len(d.Warnings))
		for _, w := range d.Warnings {
			b.WriteString("\n" + strings.TrimSpace(w) + "\n")
		}
	}

	if in.Setup != nil {
		b.WriteString("\n### Setup checks (from mead)\n")
		s := in.Setup
		fmt.Fprintf(&b, "Homebrew prefix: %s\n", orNone(s.Prefix))
		fmt.Fprintf(&b, "brew mead uses: %s\n", orNone(s.Brew))
		fmt.Fprintf(&b, "First brew on PATH: %s\n", orNone(s.PathBrew))
		fmt.Fprintf(&b, "Shell: %s\n", orNone(s.Shell))
		for _, c := range s.Checks {
			line := fmt.Sprintf("- %s: %s", c.ID, c.Status)
			if c.Reason != "" {
				line += " (" + c.Reason + ")"
			}
			if len(c.Items) > 0 {
				line += ": " + strings.Join(c.Items, ", ")
			}
			b.WriteString(line + "\n")
		}
	}

	if j := in.Job; j != nil {
		b.WriteString("\n### Failed command\n")
		fmt.Fprintf(&b, "Job: %s\n", j.Title)
		if j.Command != "" {
			fmt.Fprintf(&b, "Command: %s\n", j.Command)
		}
		fmt.Fprintf(&b, "Status: %s, exit code %d\n", orUnknown(j.Status), j.ExitCode)
		if j.Error != "" {
			fmt.Fprintf(&b, "Error: %s\n", j.Error)
		}
		out := j.Output
		cut := j.Trimmed
		if len(out) > MaxJobLines {
			out, cut = out[len(out)-MaxJobLines:], true
		}
		note := ""
		if cut {
			note = " (earlier lines left out)"
		}
		fmt.Fprintf(&b, "Last %d lines of output%s:\n```\n%s\n```\n", len(out), note, strings.Join(out, "\n"))
	}

	return r.Text(b.String())
}

func section(b *strings.Builder, title, text, err string) {
	fmt.Fprintf(b, "\n### %s\n", title)
	text = strings.TrimSpace(text)
	switch {
	case text != "":
		b.WriteString(text + "\n")
	case err != "":
		fmt.Fprintf(b, "Couldn't be read: %s\n", err)
	default:
		b.WriteString("Not available.\n")
	}
}

func orUnknown(s string) string {
	if strings.TrimSpace(s) == "" {
		return "unknown"
	}
	return s
}

func orNone(s string) string {
	if strings.TrimSpace(s) == "" {
		return "none found"
	}
	return s
}
