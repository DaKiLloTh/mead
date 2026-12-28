package failexplain

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fixture(t *testing.T, name string) []string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatal(err)
	}
	return strings.Split(strings.TrimRight(string(b), "\n"), "\n")
}

// Each fixture is output Homebrew printed (captured with read-only brew
// commands, copied from the cited Homebrew issues, or written from the exact
// strings in Homebrew's own source under Library/Homebrew).
func TestExplainTable(t *testing.T) {
	cases := []struct {
		file    string
		kind    Kind
		action  Action
		command string
		retry   bool
		params  map[string]string
	}{
		{"app_management_issue_24367.txt", AppManagement, ActionOpenPrivacy, "", true, map[string]string{"app": "/Applications/Netbird UI.app"}},
		{"app_management_brew_source.txt", AppManagement, ActionOpenPrivacy, "", true, nil},
		{"group_lookup_issue_24140.txt", GroupLookup, ActionNone, "brew update", false, nil},
		{"external_prefix_issue_24772.txt", ExternalPrefix, ActionNone, "brew --prefix", false, nil},
		{"sandbox_issue_24124.txt", Sandbox, ActionNone, "brew update", false, nil},
		{"disk_full_unpack.txt", DiskFull, ActionOpenMaintenance, "", true, nil},
		{"disk_full_write.txt", DiskFull, ActionOpenMaintenance, "", true, nil},
		{"rate_limit.txt", RateLimit, ActionOpenGitHubToken, "", true, map[string]string{"wait": "43 minutes 12 seconds"}},
		{"checksum.txt", Checksum, ActionNone, "rm '/Users/me/Library/Caches/Homebrew/downloads/abc--foo-1.0.tar.gz'", true, nil},
		{"locked.txt", Locked, ActionNone, "ps aux | grep '[b]rew'", true, map[string]string{"path": "/opt/homebrew/Cellar/wget"}},
		{"conflict.txt", Conflict, ActionNone, "brew unlink tar", false, nil},
		{"app_exists.txt", AppExists, ActionNone, "brew install --cask --force visual-studio-code", false, map[string]string{"app": "/Applications/Visual Studio Code.app"}},
		{"untrusted_tap.txt", UntrustedTap, ActionOpenTrust, "", false, map[string]string{"tap": "hashicorp/tap"}},
		{"offline.txt", Offline, ActionNone, "curl -I https://formulae.brew.sh", true, nil},
		{"build_tools.txt", BuildTools, ActionNone, "xcode-select --install", true, nil},
		{"no_formula.txt", NotFound, ActionNone, "brew search nonexistentxyzzy", false, map[string]string{"name": "nonexistentxyzzy"}},
		{"no_cask.txt", NotFound, ActionNone, "brew search nonexistentxyzzy", false, nil},
		{"already_installed_warning.txt", AlreadyInstalled, ActionNone, "brew reinstall ripgrep", false, map[string]string{"name": "ripgrep"}},
	}
	seen := map[Kind]bool{}
	for _, c := range cases {
		t.Run(c.file, func(t *testing.T) {
			e := Explain(1, "exit status 1", fixture(t, c.file))
			if e == nil {
				t.Fatal("no explanation")
			}
			seen[e.Kind] = true
			if e.Kind != c.kind || e.Action != c.action || e.Command != c.command || e.Retry != c.retry {
				t.Errorf("got kind=%s action=%q command=%q retry=%v", e.Kind, e.Action, e.Command, e.Retry)
			}
			for k, v := range c.params {
				if e.Params[k] != v {
					t.Errorf("param %s = %q, want %q", k, e.Params[k], v)
				}
			}
			if e.Summary == "" || e.Cause == "" || e.NextStep == "" {
				t.Errorf("a sentence is empty: %+v", e)
			}
			if strings.Contains(e.Summary+e.Cause+e.NextStep, "\u2014") {
				t.Error("em-dash in copy")
			}
		})
	}
	for _, k := range Kinds() {
		if !seen[k] {
			t.Errorf("kind %s has no fixture in the table", k)
		}
	}
}

func TestExplainIgnoresWhatItDoesNotKnow(t *testing.T) {
	if e := Explain(1, "exit status 1", []string{"==> Installing foo", "Error: something nobody has seen before"}); e != nil {
		t.Errorf("unknown failure explained: %+v", e)
	}
	if Explain(1, "", nil) != nil || Explain(1, "", []string{"", "  "}) != nil {
		t.Error("empty output explained")
	}
}

// A job the user stopped is not a failure to explain, even when its last lines
// look like one (#520).
func TestExplainSkipsStoppedJobs(t *testing.T) {
	lines := fixture(t, "offline.txt")
	if Explain(-1, "signal: killed", lines) != nil {
		t.Error("killed job explained")
	}
	if Explain(130, "", lines) != nil {
		t.Error("interrupted job explained")
	}
}

func TestExplainReadsOnlyTheLastLines(t *testing.T) {
	lines := append(fixture(t, "offline.txt"), make([]string, MaxLines)...)
	if Explain(1, "", lines) != nil {
		t.Error("a failure older than the last 200 lines was explained")
	}
}

func TestExplainStripsTerminalCodes(t *testing.T) {
	e := Explain(1, "", []string{"\x1b[31mError:\x1b[0m No space left on device"})
	if e == nil || e.Kind != DiskFull {
		t.Errorf("got %+v", e)
	}
}

// App Management beats the generic sandbox and disk rules, and an earlier
// harmless "already installed" warning never hides the real failure.
func TestExplainPicksTheRealFailure(t *testing.T) {
	lines := append(fixture(t, "already_installed_warning.txt"), fixture(t, "offline.txt")...)
	if e := Explain(1, "", lines); e == nil || e.Kind != Offline {
		t.Errorf("got %+v", e)
	}
}

func TestChecksumCommandIsQuoted(t *testing.T) {
	e := Explain(1, "", []string{"SHA-256 mismatch", "    File: /tmp/it's here/x.tar.gz"})
	if e == nil || e.Command != `rm '/tmp/it'\''s here/x.tar.gz'` {
		t.Errorf("got %+v", e)
	}
	// A path with a line break can't be quoted safely, so no command is offered.
	if _, ok := shellQuote("a\nb"); ok {
		t.Error("quoted a newline")
	}
}

func TestEveryKindHasTranslatedText(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("..", "..", "frontend", "src", "i18n", "locales", "en", "translation.json"))
	if err != nil {
		t.Fatal(err)
	}
	en := string(b)
	for _, k := range Kinds() {
		if !strings.Contains(en, `"`+string(k)+`": {`) {
			t.Errorf("en.json has no failExplain text for %s", k)
		}
	}
}
