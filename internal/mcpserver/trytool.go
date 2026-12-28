package mcpserver

import (
	"context"
	"errors"
	"strings"

	"mead/internal/trytool"
)

// ProposeTry is the read tool that suggests trying a formula's command. It
// runs nothing: only the person can, with the Run button in mead's Try it
// panel.
const ProposeTry = "propose_try"

type proposeTryArgs struct {
	Name    string   `json:"name" jsonschema:"the formula to try, such as ripgrep"`
	Command string   `json:"command,omitempty" jsonschema:"the command in the formula to run, such as rg for ripgrep. Defaults to the formula's name"`
	Args    []string `json:"args,omitempty" jsonschema:"the arguments for the command, one entry each, such as [\"--version\"]. Defaults to nothing, which the person can change before running"`
}

// TryProposal is what an assistant tells the person about a try.
type TryProposal struct {
	Formula string   `json:"formula"`
	Command string   `json:"command"`
	Args    []string `json:"args"`
	// Installed says whether the formula is on this Mac already.
	Installed bool `json:"installed"`
	// Terminal is the exact command mead would run, as typed in a terminal.
	Terminal string `json:"terminal"`
	// Ran is always false. An assistant can't run it.
	Ran bool `json:"ran"`
	// ForThePerson says what to tell them.
	ForThePerson string `json:"forThePerson"`
	// Downloads says what Run would download.
	Downloads string `json:"downloads"`
}

// proposeTry checks a try and describes it, using info to see whether the
// formula is installed. It never runs anything.
func proposeTry(ctx context.Context, b Backend, p Permissions, a proposeTryArgs) (*TryProposal, error) {
	name := strings.TrimSpace(a.Name)
	if name == "" {
		return nil, errors.New("give the formula's name")
	}
	if err := checkName(p, name); err != nil {
		return nil, err
	}
	plan, err := trytool.Build(name, strings.TrimSpace(a.Command), a.Args, false)
	if err != nil {
		return nil, err
	}
	d, err := b.Info(ctx, name, false)
	if err != nil {
		return nil, err
	}
	out := &TryProposal{Formula: plan.Formula, Command: plan.Command, Args: plan.Args, Installed: d.Installed, Terminal: plan.Display}
	if d.Installed {
		out.Downloads = "Nothing: " + name + " is already installed."
	} else {
		out.Downloads = "brew exec installs " + name + " and the dependencies it's missing first, with brew install, and they stay installed afterwards. Use plan_install to say what and how much."
	}
	out.ForThePerson = "I can't run this myself. To try it, open " + name + " in mead (Search, or its details), press Try it, and press Run. " +
		"mead shows the exact command first, runs it in Homebrew's sandbox with no network unless they allow it, stops it after a minute, and shows the output. " +
		"Type the arguments " + argsHint(plan.Args) + " in the panel."
	return out, nil
}

func argsHint(args []string) string {
	if len(args) == 0 {
		return "you want (or leave them empty)"
	}
	return "`" + trytool.Quote(args) + "`"
}
