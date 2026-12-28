package diagnostics

import (
	"fmt"
	"strings"
	"testing"

	"mead/internal/redact"
	"mead/internal/setupcheck"
)

// Made-up secrets and names, never real ones.
var (
	classic = "ghp_" + strings.Repeat("Ab1Cd2Ef", 5)
	fine    = "github_pat_11AAAAAA0" + strings.Repeat("zZ_9", 15)
	oauth   = "gho_" + strings.Repeat("Gh7Jk8Lm", 5)
)

var who = redact.Redactor{Home: "/Users/frodo", User: "frodo", Host: "Frodos-MacBook-Air.local"}

func full() Input {
	return Input{
		MeadVersion: "3.5.0",
		MacOS:       "15.2",
		Arch:        "arm64",
		Chip:        "Apple M2",
		BrewVersion: "Homebrew 5.0.3",
		BrewConfig:  "HOMEBREW_VERSION: 5.0.3\nHOMEBREW_PREFIX: /opt/homebrew\nHOMEBREW_GITHUB_API_TOKEN: set\nmacOS: 15.2-arm64",
		Doctor:      &Doctor{At: "2026-12-28T10:00:00Z", Warnings: []string{"Warning: Unbrewed dylibs were found in /usr/local/lib."}},
		Setup: &setupcheck.Report{Prefix: "/opt/homebrew", Brew: "/opt/homebrew/bin/brew", PathBrew: "/opt/homebrew/bin/brew", Shell: "/bin/zsh",
			Checks: []setupcheck.Check{{ID: "shell", Status: "ok"}, {ID: "shadow", Status: "warning", Reason: "pyenv", Items: []string{"/Users/frodo/.pyenv/shims"}}}},
	}
}

func TestBuildHasTheSectionsHomebrewAsksFor(t *testing.T) {
	got := Build(full(), who)
	for _, want := range []string{
		"Nothing was sent anywhere", "### System", "mead: 3.5.0", "macOS: 15.2 (arm64)", "Chip: Apple M2", "Rosetta 2: no",
		"Homebrew 5.0.3", "### brew config", "HOMEBREW_PREFIX: /opt/homebrew", "### brew doctor", "1 warning(s)", "Unbrewed dylibs",
		"### Setup checks", "Homebrew prefix: /opt/homebrew", "First brew on PATH: /opt/homebrew/bin/brew", "Shell: /bin/zsh", "- shadow: warning (pyenv): ~/.pyenv/shims",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in:\n%s", want, got)
		}
	}
	if strings.Contains(got, "### Failed command") {
		t.Error("no job, so no failed command section")
	}
}

func TestBuildSaysWhenDoctorDidNotRun(t *testing.T) {
	in := full()
	in.Doctor = nil
	if got := Build(in, who); !strings.Contains(got, "Not run in this session") {
		t.Errorf("got:\n%s", got)
	}
	in.Doctor = &Doctor{At: "t", Err: "brew crashed"}
	if got := Build(in, who); !strings.Contains(got, "couldn't finish: brew crashed") {
		t.Errorf("got:\n%s", got)
	}
	in.Doctor = &Doctor{At: "t"}
	if got := Build(in, who); !strings.Contains(got, "ready to brew") {
		t.Errorf("got:\n%s", got)
	}
}

func TestBuildWhenACommandFailed(t *testing.T) {
	in := Input{BrewConfigErr: "could not find the `brew` executable", Rosetta: true}
	got := Build(in, who)
	for _, want := range []string{"mead: unknown", "macOS: unknown", "mead runs under Rosetta", "Couldn't be read: could not find", "Not available."} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in:\n%s", want, got)
		}
	}
	if strings.Contains(got, "Setup checks") {
		t.Error("no setup report, no section")
	}
	in.Setup = &setupcheck.Report{}
	if got := Build(in, who); !strings.Contains(got, "Homebrew prefix: none found") {
		t.Errorf("got:\n%s", got)
	}
}

func lines(n int) []string {
	out := make([]string, n)
	for i := range out {
		out[i] = fmt.Sprintf("line %d", i+1)
	}
	return out
}

func TestBuildFailedJob(t *testing.T) {
	in := full()
	in.Job = &Job{Title: "Upgrade jq", Command: "brew upgrade jq", Status: "failed", ExitCode: 1, Error: "exit status 1", Output: lines(5)}
	got := Build(in, who)
	for _, want := range []string{"### Failed command", "Job: Upgrade jq", "Command: brew upgrade jq", "Status: failed, exit code 1", "Error: exit status 1", "Last 5 lines of output:", "line 1\nline 2", "line 5\n```"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in:\n%s", want, got)
		}
	}
	if strings.Contains(got, "earlier lines left out") {
		t.Error("nothing was left out")
	}
}

func TestBuildKeepsOnlyTheLast200Lines(t *testing.T) {
	in := Input{Job: &Job{Title: "Upgrade", Output: lines(450)}}
	got := Build(in, who)
	if !strings.Contains(got, "Last 200 lines of output (earlier lines left out)") || strings.Contains(got, "\nline 250\n") || !strings.Contains(got, "\nline 251\n") || !strings.Contains(got, "\nline 450\n") {
		t.Errorf("wrong slice of output")
	}
	in.Job = &Job{Title: "Upgrade", Output: lines(10), Trimmed: true}
	if got := Build(in, who); !strings.Contains(got, "earlier lines left out") {
		t.Error("a log that was already trimmed should say so")
	}
}

// The text is what the user copies into a public bug report, so nothing about
// them may be in it, wherever it came from.
func TestBuildRemovesWhoThisIsFromEverySection(t *testing.T) {
	in := full()
	in.BrewVersionErr = ""
	in.BrewConfig += "\nHOMEBREW_CACHE: /Users/frodo/Library/Caches/Homebrew\nHOMEBREW_GITHUB_API_TOKEN=" + classic +
		"\nHostname: Frodos-MacBook-Air.local\nOwner: frodo\nGit remote: https://frodo:" + fine + "@github.com/Homebrew/brew"
	in.Doctor.Warnings = []string{"Warning: /Users/frodo/bin/tool is owned by frodo, contact frodo@bag-end.example for " + oauth}
	in.Setup.Shell = "/Users/frodo/.nix-profile/bin/fish"
	in.Setup.Checks = append(in.Setup.Checks, setupcheck.Check{ID: "casks", Status: "info", Items: []string{"/Users/frodo/Applications/Thing.app"}})
	in.Job = &Job{
		Title: "Upgrade frodo-tool", Command: "brew upgrade --cask /Users/frodo/x", Status: "failed", ExitCode: 1,
		Error:  "Frodos-MacBook-Air said no",
		Output: []string{"==> Downloading https://token:" + classic + "@example.com/x", "Authorization: Bearer " + fine, "cp: /Users/frodo/Library/x: Permission denied", "mail frodo@bag-end.example"},
	}
	got := Build(in, who)
	for _, bad := range []string{"frodo", "Frodo", "/Users/", classic, fine, oauth, "bag-end", "ghp_", "github_pat_", "gho_"} {
		if strings.Contains(got, bad) {
			t.Errorf("%q survived in:\n%s", bad, got)
		}
	}
	for _, kept := range []string{"~/Library/Caches/Homebrew", "HOMEBREW_GITHUB_API_TOKEN: set", "Permission denied", "~/Applications/Thing.app", "HOMEBREW_PREFIX: /opt/homebrew"} {
		if !strings.Contains(got, kept) {
			t.Errorf("%q was lost from:\n%s", kept, got)
		}
	}
}

func TestBuildRemovesTheSavedToken(t *testing.T) {
	redact.SetSecret("saved-but-odd-looking-token-1")
	t.Cleanup(func() { redact.SetSecret("") })
	in := Input{BrewConfig: "something printed saved-but-odd-looking-token-1 here"}
	if got := Build(in, redact.Redactor{}); strings.Contains(got, "saved-but-odd") {
		t.Errorf("got:\n%s", got)
	}
}

func TestIssueURLIsHomebrewsForm(t *testing.T) {
	if IssueURL != "https://github.com/Homebrew/brew/issues/new/choose" {
		t.Fatal(IssueURL)
	}
}
