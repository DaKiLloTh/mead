package mcpserver

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func TestProposeTryReturnsTheCommandAndRunsNothing(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	got, isErr := call(t, c, ProposeTry, map[string]any{"name": "ripgrep", "command": "rg", "args": []string{"--version", "two words"}})
	if isErr {
		t.Fatalf("refused: %s", got)
	}
	var p TryProposal
	if err := json.Unmarshal([]byte(got), &p); err != nil {
		t.Fatal(err)
	}
	if p.Formula != "ripgrep" || p.Command != "rg" || p.Ran || len(p.Args) != 2 {
		t.Errorf("proposal = %+v", p)
	}
	if p.Terminal != "brew exec --formulae=ripgrep '--sandbox=<temporary folder>' --deny-network -- rg --version 'two words'" {
		t.Errorf("terminal = %s", p.Terminal)
	}
	for _, want := range []string{"I can't run this myself", "Try it", "Run"} {
		if !strings.Contains(p.ForThePerson, want) {
			t.Errorf("forThePerson lacks %q: %s", want, p.ForThePerson)
		}
	}
	// It says plainly that brew exec leaves an installed formula installed.
	if !strings.Contains(p.Downloads, "stay installed") {
		t.Errorf("downloads = %s", p.Downloads)
	}
	if len(f.changes) != 0 {
		t.Errorf("it changed something: %v", f.changes)
	}
}

func TestProposeTryDefaultsTheCommand(t *testing.T) {
	c := connect(t, newFake())
	got, isErr := call(t, c, ProposeTry, map[string]any{"name": "node@20"})
	if isErr || !strings.Contains(got, `"command": "node"`) || !strings.Contains(got, "you want (or leave them empty)") {
		t.Errorf("got %s, %v", got, isErr)
	}
}

func TestProposeTryRefusals(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	for name, args := range map[string]map[string]any{
		"no name":      {},
		"blank":        {"name": " "},
		"flag":         {"name": "--help"},
		"path command": {"name": "jq", "command": "/bin/sh"},
		"newline arg":  {"name": "jq", "args": []string{"a\nb"}},
	} {
		if got, isErr := call(t, c, ProposeTry, args); !isErr {
			t.Errorf("%s was answered: %s", name, got)
		}
	}
	f.err = errors.New("No available formula")
	if got, isErr := call(t, c, ProposeTry, map[string]any{"name": "nope"}); !isErr || !strings.Contains(got, "No available formula") {
		t.Errorf("unknown formula: %s, %v", got, isErr)
	}
	f.err = nil
	f.perms.OtherTaps = false
	if got, isErr := call(t, c, ProposeTry, map[string]any{"name": "someone/tap/x"}); !isErr || !strings.Contains(got, "tap") {
		t.Errorf("a tap: %s, %v", got, isErr)
	}
	f.perms.Tools[ProposeTry] = false
	if got, isErr := call(t, c, ProposeTry, map[string]any{"name": "jq"}); !isErr || !strings.Contains(got, ProposeTry) {
		t.Errorf("turned off: %s, %v", got, isErr)
	}
}

func TestProposeTryIsAReadToolOnByDefault(t *testing.T) {
	if !DefaultPermissions().Allows(ProposeTry) {
		t.Error("propose_try should be on by default, since it only describes a command")
	}
	for _, c := range ChangeTools {
		if c == ProposeTry {
			t.Error("propose_try isn't a change tool")
		}
	}
}
