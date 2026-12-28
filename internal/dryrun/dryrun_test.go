package dryrun

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestBrewChanges(t *testing.T) {
	changing := [][]string{
		{"install", "wget"}, {"install", "--cask", "x"}, {"uninstall", "x"}, {"remove", "x"}, {"reinstall", "x"},
		{"upgrade"}, {"upgrade", "--cask", "x"}, {"update"}, {"update-reset", "/x"}, {"pin", "x"}, {"unpin", "x"},
		{"link", "x"}, {"unlink", "x"}, {"migrate", "x"}, {"tap", "a/b"}, {"tap", "--repair"}, {"untap", "a/b"},
		{"untap", "--force", "a/b"}, {"cleanup"}, {"cleanup", "--prune=all"}, {"autoremove"}, {"postinstall", "x"},
		{"trust", "--tap", "a/b"}, {"untrust", "--tap", "a/b"}, {"analytics", "on"}, {"analytics", "off"},
		{"services", "start", "x"}, {"services", "stop", "x"}, {"services", "restart", "x"}, {"services", "kill", "x"},
		{"services", "run", "x"}, {"services", "cleanup"}, {"bundle"}, {"bundle", "install", "--file=x"},
		{"bundle", "--file=x"}, {"bundle", "cleanup", "--force", "--file=x"}, {"bundle", "dump", "--file=x"},
		{"developer", "on"}, {"exec", "--formulae=jq", "--", "jq"}, {"nodenv-sync"}, {"pyenv-sync"}, {"rbenv-sync"}, {"x", "jq"}, {"trust", "--json=v1", "--tap", "a/b"}, {"trust", "--json=v1", "a/b"}, {"trust"},
	}
	for _, args := range changing {
		if !BrewChanges(args) {
			t.Errorf("brew %v should count as changing", args)
		}
	}
	reading := [][]string{
		{}, {"--prefix"}, {"--version"}, {"list", "--versions"}, {"info", "--json=v2", "x"}, {"outdated"}, {"search", "x"},
		{"tap"}, {"tap-info", "--json"}, {"services", "info", "--all", "--json"}, {"services", "list"}, {"doctor"},
		{"config"}, {"commands", "--quiet"}, {"bundle", "check", "--file=x"}, {"bundle", "list", "--file=x"},
		{"bundle", "cleanup", "--file=x"}, {"bundle", "dump"}, {"bundle", "dump", "--force", "--file=-"}, {"fetch", "--cask", "x"}, {"cleanup", "--dry-run"},
		{"cleanup", "-n"}, {"autoremove", "--dry-run"}, {"upgrade", "--dry-run", "x"}, {"link", "--dry-run", "x"},
		{"analytics"}, {"developer"}, {"deps", "x"}, {"uses", "x"},
		{"trust", "--json=v1"}, {"install", "--dry-run", "--formula", "x"}, {"ruby", "-e", "puts 1"},
	}
	for _, args := range reading {
		if BrewChanges(args) {
			t.Errorf("brew %v only reads", args)
		}
	}
}

func TestMasChanges(t *testing.T) {
	for _, a := range [][]string{{"install", "1"}, {"get", "1"}, {"upgrade"}, {"upgrade", "1"}, {"uninstall", "1"}, {"purchase", "1"}} {
		if !MasChanges(a) {
			t.Errorf("mas %v should count as changing", a)
		}
	}
	for _, a := range [][]string{{}, {"list"}, {"outdated"}, {"search", "--price", "--", "x"}, {"info", "1"}} {
		if MasChanges(a) {
			t.Errorf("mas %v only reads", a)
		}
	}
}

func TestSystemChanges(t *testing.T) {
	if !SystemChanges("xattr", []string{"-d", "com.apple.quarantine", "/Applications/x.app"}) {
		t.Error("xattr -d changes the app")
	}
	if SystemChanges("xattr", []string{"/Applications/x.app"}) {
		t.Error("plain xattr reads")
	}
	if !SystemChanges("tmutil", []string{"localsnapshot"}) {
		t.Error("tmutil localsnapshot changes the Mac")
	}
	if SystemChanges("tmutil", []string{"listlocalsnapshots", "/"}) {
		t.Error("listing snapshots reads")
	}
	if SystemChanges("spctl", []string{"--assess"}) {
		t.Error("spctl --assess reads")
	}
}

func TestChangesByBinary(t *testing.T) {
	cases := []struct {
		path string
		args []string
		want bool
	}{
		{"/opt/homebrew/bin/brew", []string{"upgrade", "x"}, true},
		{"/opt/homebrew/bin/brew", []string{"list"}, false},
		{"/opt/homebrew/bin/mas", []string{"upgrade"}, true},
		{"/usr/bin/osascript", []string{"-e", "x"}, true},
		{"/usr/bin/open", []string{"x"}, false},
	}
	for _, c := range cases {
		if got := Changes(c.path, c.args); got != c.want {
			t.Errorf("Changes(%s, %v) = %v", c.path, c.args, got)
		}
	}
}

func TestEnabledNeedsTheVariable(t *testing.T) {
	t.Setenv(Env, "")
	if Enabled() {
		t.Error("off without the variable")
	}
	for _, v := range []string{"1", "true", "YES", "on"} {
		t.Setenv(Env, v)
		if !Enabled() {
			t.Errorf("%q should turn it on", v)
		}
	}
	t.Setenv(Env, "0")
	if Enabled() {
		t.Error("0 is off")
	}
}

func TestSkip(t *testing.T) {
	t.Setenv(Env, "")
	if Skip("write x") {
		t.Error("nothing to skip when off")
	}
	t.Setenv(Env, "1")
	if !Skip("write x") {
		t.Error("should skip when on")
	}
}

func TestMessage(t *testing.T) {
	got := Message(Command("/opt/homebrew/bin/brew", []string{"upgrade", "x"}))
	if got != "dry run: would run brew upgrade x" {
		t.Errorf("got %q", got)
	}
}

func TestHold(t *testing.T) {
	t.Setenv(Env, "1")
	for in, want := range map[string]time.Duration{"": 0, "x": 0, "-5": 0, "0": 0, "250": 250 * time.Millisecond} {
		t.Setenv(HoldEnv, in)
		if got := Hold(); got != want {
			t.Errorf("%q: %v, want %v", in, got, want)
		}
	}
	t.Setenv(Env, "")
	t.Setenv(HoldEnv, "250")
	if Hold() != 0 {
		t.Error("with dry run off there is no hold")
	}
}

func TestScript(t *testing.T) {
	file := filepath.Join(t.TempDir(), "s.txt")
	if err := os.WriteFile(file, []byte("==> Upgrading fd\nError: boom\n#exit 3\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv(Env, "1")
	t.Setenv(HoldEnv, "40")
	t.Setenv(ScriptEnv, file)
	s, ok := Script()
	if !ok || len(s.Lines) != 2 || s.Lines[1] != "Error: boom" || s.ExitCode != 3 || s.Hold.Milliseconds() != 40 {
		t.Errorf("got %+v, %v", s, ok)
	}
	// Without a #exit line the job works.
	if err := os.WriteFile(file, []byte("a\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if s, _ := Script(); s.ExitCode != 0 || len(s.Lines) != 1 {
		t.Errorf("got %+v", s)
	}
	// Nothing to play when dry run is off, no file is named, or it can't be read.
	t.Setenv(Env, "")
	if _, ok := Script(); ok {
		t.Error("played a script with dry run off")
	}
	t.Setenv(Env, "1")
	t.Setenv(ScriptEnv, "")
	if _, ok := Script(); ok {
		t.Error("played a script that wasn't named")
	}
	t.Setenv(ScriptEnv, filepath.Join(t.TempDir(), "missing"))
	if _, ok := Script(); ok {
		t.Error("played a script that isn't there")
	}
}
