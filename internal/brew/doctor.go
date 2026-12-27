package brew

import (
	"context"
	"regexp"
	"strings"
)

// DoctorWarning is one warning from brew doctor.
type DoctorWarning struct {
	// Text is Homebrew's own wording.
	Text string `json:"text"`
	// Check is the Homebrew doctor check it came from, such as
	// check_for_unlinked_but_not_keg_only, or empty if mead doesn't know it.
	// brew doctor doesn't say which check produced a warning, so it's matched
	// from the text.
	Check string `json:"check"`
	// Fix is a single safe command that clears the warning, if there is one.
	Fix *DoctorFix `json:"fix,omitempty"`
}

// DoctorFix is a fix mead can run: "cleanup", or "link" with the formulae
// to link.
type DoctorFix struct {
	Kind  string   `json:"kind"`
	Names []string `json:"names"`
}

// Doctor is what `brew doctor` warns about, or nothing if all is well.
func Doctor(ctx context.Context) ([]DoctorWarning, error) {
	out, err := RunBrew(ctx, "doctor")
	if err == nil {
		return ParseDoctor(out), nil
	}
	// It exits with an error when it has warnings, which is an answer.
	if warnings := ParseDoctor(err.Error()); len(warnings) > 0 {
		return warnings, nil
	}
	return nil, err
}

// ParseDoctor splits brew doctor's output into warnings and matches each to
// its check.
func ParseDoctor(out string) []DoctorWarning {
	warnings := []DoctorWarning{}
	for _, text := range doctorWarnings(out) {
		w := DoctorWarning{Text: text}
		for _, m := range doctorMatchers {
			if m.re.MatchString(text) {
				w.Check = m.check
				if m.fix != nil {
					w.Fix = m.fix(text)
				}
				break
			}
		}
		warnings = append(warnings, w)
	}
	return warnings
}

// doctorWarnings splits brew doctor's output into its warnings, leaving out
// the note above them.
func doctorWarnings(out string) []string {
	warnings := []string{}
	for i, part := range strings.Split("\n"+out, "\nWarning: ") {
		if part = strings.TrimSpace(part); i > 0 && part != "" {
			warnings = append(warnings, part)
		}
	}
	return warnings
}

type doctorMatcher struct {
	check string
	re    *regexp.Regexp
	fix   func(text string) *DoctorFix
}

// doctorMatchers are the checks mead recognises, from Homebrew's
// Library/Homebrew/diagnostic.rb and extend/os/mac/diagnostic.rb. The first
// match wins.
var doctorMatchers = []doctorMatcher{
	{"check_for_unlinked_but_not_keg_only", regexp.MustCompile(`Some kegs in your Cellar are not linked`), unlinkedFix},
	{"check_for_broken_symlinks", regexp.MustCompile(`Broken symlinks were found`), func(string) *DoctorFix { return &DoctorFix{Kind: "cleanup"} }},
	{"check_user_path_2", regexp.MustCompile(`Homebrew's "bin" was not found in your PATH`), nil},
	{"check_user_path_3", regexp.MustCompile(`Homebrew's "sbin" was not found in your PATH`), nil},
	{"check_user_path_1", regexp.MustCompile(`occurs before .*/bin in your PATH`), nil},
	{"check_brew_path", regexp.MustCompile("Another `brew` shadows this Homebrew installation"), nil},
	{"check_for_duplicate_formulae", regexp.MustCompile(`have the same name as core (formulae|casks)`), nil},
	{"check_deprecated_disabled", regexp.MustCompile(`You should find replacements for the following (formulae|casks)|are installed as dependencies:`), nil},
	{"check_missing_deps", regexp.MustCompile(`missing dependencies`), nil},
	{"check_untrusted_taps", regexp.MustCompile(`The following taps are not trusted|Trust installed (formulae|casks)`), nil},
	{"check_tap_git_branch", regexp.MustCompile(`deprecated "master" branch|not on the default git origin branch`), nil},
	{"check_deprecated_official_taps", regexp.MustCompile(`deprecated, official taps tapped`), nil},
	{"check_git_status", regexp.MustCompile(`You have uncommitted modifications to`), nil},
	{"check_for_unsupported_macos", regexp.MustCompile(`You are using macOS .*\.\n.*do not provide support for this`), nil},
	{"check_for_stray_files", regexp.MustCompile(`Files in .* may affect Homebrew builds`), nil},
	{"check_for_unnecessary_core_tap", regexp.MustCompile(`unnecessary local (Core|Cask) tap`), nil},
	{"check_if_supported_sdk_available", regexp.MustCompile(`Your (Command Line Tools \(CLT\)|Xcode) does not support macOS`), nil},
}

// unlinkedFix links the formulae under "Run `brew link` on these:".
func unlinkedFix(text string) *DoctorFix {
	var names []string
	in := false
	for _, line := range strings.Split(text, "\n") {
		switch {
		case strings.Contains(line, "Run `brew link` on these:"):
			in = true
		case in && strings.HasPrefix(line, " ") && strings.TrimSpace(line) != "":
			names = append(names, strings.TrimSpace(line))
		case in:
			in = false
		}
	}
	if len(names) == 0 {
		return nil
	}
	for _, n := range names {
		if ValidName(n) != nil {
			return nil
		}
	}
	return &DoctorFix{Kind: "link", Names: names}
}
