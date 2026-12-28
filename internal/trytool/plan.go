// Package trytool runs one command from a Homebrew formula with brew exec, so
// someone can try a tool before deciding to keep it.
//
// brew exec installs the formula, and what it needs, with brew install when
// they aren't on this Mac yet, and leaves them installed. It then runs the
// command, optionally inside Homebrew's sandbox (writes only to a temporary
// folder, and optionally no network). Nothing here removes what it installed.
// The person sees that before they press Run, and can uninstall afterwards.
//
// The command is always an argument list and never goes through a shell.
// Nothing runs until the person asks: the package only builds the command
// (Build) and runs it when Start is called from their Run button.
package trytool

import (
	"errors"
	"fmt"
	"regexp"
	"strings"

	"mead/internal/brew"
)

const (
	maxArgs      = 64
	maxArgLength = 4096
)

// SandboxPlaceholder stands for the temporary folder in the command that is
// shown. The real folder is made when the command runs.
const SandboxPlaceholder = "<temporary folder>"

var commandPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._+-]*$`)

// Plan is the exact command a try runs.
type Plan struct {
	Formula string `json:"formula"`
	// Command is the program inside the formula that runs, such as rg for ripgrep.
	Command string `json:"command"`
	// Args are the arguments after it, one entry for each.
	Args []string `json:"args"`
	// Argv is what is given to brew, after "brew". It has SandboxPlaceholder
	// where the temporary folder goes.
	Argv []string `json:"argv"`
	// Display is the command as someone would type it in a terminal.
	Display string `json:"display"`
	// Sandboxed and DenyNetwork say how the command is boxed in.
	Sandboxed   bool `json:"sandboxed"`
	DenyNetwork bool `json:"denyNetwork"`
}

// DefaultCommand is the command a formula most likely provides. For a
// formula whose program is named differently it is the known name (ripgrep
// provides rg). Otherwise it is the formula's name without a tap or an
// @version. Commands reads the real programs of an installed formula.
func DefaultCommand(formula string) string {
	name := bare(formula)
	if c, ok := knownCommands[name]; ok {
		return c
	}
	if i := strings.Index(name, "@"); i > 0 {
		name = name[:i]
		if c, ok := knownCommands[name]; ok {
			return c
		}
	}
	return name
}

// Build checks a try and works out its command. It never runs anything.
// allowNetwork false blocks the network for the command (not for installing).
func Build(formula, command string, args []string, allowNetwork bool) (Plan, error) {
	if err := brew.ValidName(formula); err != nil {
		return Plan{}, err
	}
	if command == "" {
		command = DefaultCommand(formula)
	}
	if !commandPattern.MatchString(command) {
		return Plan{}, fmt.Errorf("%q isn't a command name. Give a name such as rg, without a path", command)
	}
	if len(args) > maxArgs {
		return Plan{}, fmt.Errorf("that's %d arguments. Use up to %d", len(args), maxArgs)
	}
	for _, a := range args {
		if len(a) > maxArgLength {
			return Plan{}, errors.New("an argument is too long")
		}
		if strings.ContainsAny(a, "\x00\r\n") {
			return Plan{}, errors.New("arguments can't contain line breaks or null characters")
		}
	}
	if args == nil {
		args = []string{}
	}
	argv := []string{"exec", "--formulae=" + formula, "--sandbox=" + SandboxPlaceholder}
	if !allowNetwork {
		argv = append(argv, "--deny-network")
	}
	argv = append(argv, "--", command)
	argv = append(argv, args...)
	display := append([]string{"brew"}, argv...)
	return Plan{
		Formula: formula, Command: command, Args: args, Argv: argv,
		Display: Quote(display), Sandboxed: true, DenyNetwork: !allowNetwork,
	}, nil
}

// Quote writes words as a terminal command line, quoting the ones that need
// it. It is only for showing a command: nothing is ever run from this text.
func Quote(words []string) string {
	out := make([]string, len(words))
	for i, w := range words {
		out[i] = quoteWord(w)
	}
	return strings.Join(out, " ")
}

func quoteWord(w string) string {
	if w != "" && !strings.ContainsFunc(w, func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || strings.ContainsRune("-_.,:/=+@%", r))
	}) {
		return w
	}
	return "'" + strings.ReplaceAll(w, "'", `'\''`) + "'"
}

// SplitArgs turns what someone typed into arguments, the way a terminal
// would split words, but with nothing else a terminal does: no variables, no
// globs, no pipes, no backquotes. Spaces separate words. Single or double
// quotes group words, and a backslash keeps the next character as it is.
func SplitArgs(line string) ([]string, error) {
	args := []string{}
	var cur strings.Builder
	inWord := false
	var quote rune
	escaped := false
	for _, r := range line {
		switch {
		case escaped:
			cur.WriteRune(r)
			escaped = false
		case r == '\\' && quote != '\'':
			escaped, inWord = true, true
		case quote != 0:
			if r == quote {
				quote = 0
			} else {
				cur.WriteRune(r)
			}
		case r == '\'' || r == '"':
			quote, inWord = r, true
		case r == ' ' || r == '\t':
			if inWord {
				args = append(args, cur.String())
				cur.Reset()
				inWord = false
			}
		default:
			cur.WriteRune(r)
			inWord = true
		}
	}
	if quote != 0 {
		return nil, errors.New("a quote isn't closed")
	}
	if escaped {
		return nil, errors.New("the line ends with a backslash")
	}
	if inWord {
		args = append(args, cur.String())
	}
	return args, nil
}
