package trytool

import (
	"reflect"
	"strings"
	"testing"
)

func TestDefaultCommand(t *testing.T) {
	for in, want := range map[string]string{
		"jq": "jq", "node@20": "node", "user/tap/foo": "foo", "user/tap/foo@1.2": "foo", "ripgrep": "rg", "httpie": "http",
		"the_silver_searcher": "ag", "git-delta": "delta", "neovim": "nvim", "python@3.13": "python3", "homebrew/core/ripgrep": "rg", "fd": "fd",
	} {
		if got := DefaultCommand(in); got != want {
			t.Errorf("DefaultCommand(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestBuildMakesTheExactCommand(t *testing.T) {
	p, err := Build("jq", "", []string{"--version"}, false)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"exec", "--formulae=jq", "--sandbox=" + SandboxPlaceholder, "--deny-network", "--", "jq", "--version"}
	if !reflect.DeepEqual(p.Argv, want) {
		t.Errorf("argv = %v, want %v", p.Argv, want)
	}
	if p.Display != "brew exec --formulae=jq '--sandbox=<temporary folder>' --deny-network -- jq --version" {
		t.Errorf("display = %q", p.Display)
	}
	if !p.Sandboxed || !p.DenyNetwork || p.Command != "jq" || p.Formula != "jq" {
		t.Errorf("plan = %+v", p)
	}
}

func TestBuildAllowNetworkDropsTheFlag(t *testing.T) {
	p, err := Build("curl", "curl", nil, true)
	if err != nil {
		t.Fatal(err)
	}
	if p.DenyNetwork || strings.Contains(p.Display, "--deny-network") {
		t.Errorf("network should be allowed: %+v", p)
	}
	if p.Args == nil || len(p.Args) != 0 {
		t.Errorf("args should be an empty list, got %#v", p.Args)
	}
}

func TestBuildKeepsArgumentsAsOneEach(t *testing.T) {
	args := []string{"a b", "$(rm -rf ~)", "; reboot", "`id`", "it's", "--flag=x y"}
	p, err := Build("jq", "jq", args, false)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(p.Argv[len(p.Argv)-len(args):], args) {
		t.Errorf("arguments changed: %v", p.Argv)
	}
	// The display is quoted so pasting it into a terminal means the same thing.
	if !strings.Contains(p.Display, `'$(rm -rf ~)'`) || !strings.Contains(p.Display, `'it'\''s'`) {
		t.Errorf("display isn't quoted: %s", p.Display)
	}
}

func TestBuildRefusesWhatIsntSafe(t *testing.T) {
	long := strings.Repeat("a", maxArgLength+1)
	many := make([]string, maxArgs+1)
	for _, c := range []struct {
		name, formula, command string
		args                   []string
	}{
		{"flag as formula", "--help", "x", nil},
		{"empty formula", "", "x", nil},
		{"traversal formula", "a/../b", "x", nil},
		{"path as command", "jq", "./jq", nil},
		{"absolute command", "jq", "/bin/sh", nil},
		{"flag as command", "jq", "--version", nil},
		{"command with space", "jq", "jq x", nil},
		{"command with semicolon", "jq", "jq;ls", nil},
		{"newline argument", "jq", "jq", []string{"a\nb"}},
		{"null argument", "jq", "jq", []string{"a\x00b"}},
		{"long argument", "jq", "jq", []string{long}},
		{"too many arguments", "jq", "jq", many},
	} {
		if _, err := Build(c.formula, c.command, c.args, false); err == nil {
			t.Errorf("%s: should be refused", c.name)
		}
	}
}

func TestSplitArgs(t *testing.T) {
	for in, want := range map[string][]string{
		"":                           {},
		"   ":                        {},
		"--version":                  {"--version"},
		"  -n  5 file ":              {"-n", "5", "file"},
		`say "hello world" 'a b'`:    {"say", "hello world", "a b"},
		`a\ b c`:                     {"a b", "c"},
		`"a'b" 'c"d'`:                {"a'b", `c"d`},
		`'' x`:                       {"", "x"},
		`$HOME $(id) ; | > *`:        {"$HOME", "$(id)", ";", "|", ">", "*"},
		"`id` ~":                     {"`id`", "~"},
		`"a\"b"`:                     {`a"b`},
		`'a\b'`:                      {`a\b`},
		"tab\tseparated":             {"tab", "separated"},
		`--filter='.[] | select(1)'`: {"--filter=.[] | select(1)"},
	} {
		got, err := SplitArgs(in)
		if err != nil {
			t.Errorf("SplitArgs(%q): %v", in, err)
			continue
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("SplitArgs(%q) = %q, want %q", in, got, want)
		}
	}
	for _, bad := range []string{`"open`, `'open`, `end\`} {
		if _, err := SplitArgs(bad); err == nil {
			t.Errorf("SplitArgs(%q) should fail", bad)
		}
	}
}

func TestQuote(t *testing.T) {
	if got := Quote([]string{"a", "", "b c", "x=y", "it's"}); got != `a '' 'b c' x=y 'it'\''s'` {
		t.Errorf("Quote = %s", got)
	}
}
