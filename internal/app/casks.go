package app

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"mead/internal/brew"
	"mead/internal/dryrun"
	"mead/internal/trytool"
)

// CheckCasks compares each installed cask's Caskroom record with what is on
// disk: a deleted app, an installer package that left no receipt, a Caskroom
// folder an update left empty, and an app at another version. It reads files
// and apps' Info.plist files, and never opens an app or changes anything.
func (a *App) CheckCasks() (brew.CaskCheck, error) {
	return readTimeout(a.ctx, readNormal, func(ctx context.Context) (brew.CaskCheck, error) {
		return a.checkCasks(ctx)
	})
}

func (a *App) checkCasks(ctx context.Context) (brew.CaskCheck, error) {
	root := a.caskroom
	if root == "" {
		var err error
		if root, err = brew.CaskroomPath(ctx); err != nil {
			return brew.CaskCheck{}, err
		}
	}
	opt := brew.DefaultCaskCheckOptions(ctx, a.store.CaskAppDir(), a.store.SkippedCasks())
	if a.caskCheckOptions != nil {
		a.caskCheckOptions(&opt)
	}
	return brew.CheckCaskroom(root, opt), nil
}

// SetCaskSkipped makes the check ignore a cask, or look at it again. For an
// app on a drive that isn't plugged in, or one kept somewhere Homebrew
// doesn't know. It changes only mead's own settings.
func (a *App) SetCaskSkipped(name string, skip bool) error {
	if err := brew.ValidName(name); err != nil {
		return err
	}
	return a.store.SetCaskSkipped(name, skip)
}

// FormulaCommands lists the programs an installed formula put in its bin and
// sbin, with whether each is on the PATH. It reads folders and runs nothing
// from the formula. For a formula that has a service it says so, because
// those are started from Services.
func (a *App) FormulaCommands(name string) (trytool.FormulaCommands, error) {
	if err := brew.ValidName(name); err != nil {
		return trytool.FormulaCommands{}, err
	}
	ctx, cancel := context.WithTimeout(a.previewContext(), 45*time.Second)
	defer cancel()
	out := a.tryRunner().FormulaCommands(ctx, name)
	if out.Installed {
		list := a.services
		if list == nil {
			list = brew.Services
		}
		if services, err := list(ctx); err == nil {
			short := name[strings.LastIndex(name, "/")+1:]
			for _, s := range services {
				if s.Name == short {
					out.IsService = true
				}
			}
		}
	}
	return out, nil
}

// OpenCommandInTerminal opens Terminal with one of a formula's commands typed
// at the prompt and not run, so the person sees it and presses Return. The
// command has to be one the formula installed: the line is worked out here,
// not taken from the screen.
func (a *App) OpenCommandInTerminal(name, command string) error {
	if err := brew.ValidName(name); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(a.previewContext(), 45*time.Second)
	defer cancel()
	line := a.tryRunner().FormulaCommandLine(ctx, name, command)
	if line == "" {
		return fmt.Errorf("%s doesn't install a command named %q", name, command)
	}
	if dryrun.Skip("open Terminal with " + line + " typed") {
		return nil
	}
	open := a.openTerminal
	if open == nil {
		open = openTerminalWith
	}
	return open(line)
}

// terminalScript is the .command file Terminal opens. A zsh prompt starts
// with the line already typed, using print -z at the first prompt. Other
// shells get the line copied and a note, because typing into them from
// outside isn't possible. Nothing in it runs the line.
func terminalScript(line string) string {
	q := "'" + strings.ReplaceAll(line, "'", `'\''`) + "'"
	return `#!/bin/zsh
rm -f -- "$0"
rmdir -- "$(dirname -- "$0")" 2>/dev/null
dir=$(mktemp -d "${TMPDIR:-/tmp}/mead-term.XXXXXX") || exit 1
case "$SHELL" in
  */zsh)
    cat > "$dir/.zshenv" <<'RC'
ZDOTDIR="${MEAD_ORIG_ZDOTDIR:-$HOME}"
[ -f "$ZDOTDIR/.zshenv" ] && source "$ZDOTDIR/.zshenv"
_mead_type() {
  print -z -- "$MEAD_TYPED_LINE"
  unset MEAD_TYPED_LINE MEAD_ORIG_ZDOTDIR
  precmd_functions=(${precmd_functions:#_mead_type})
  rm -rf -- "$MEAD_TYPED_DIR"
  unset MEAD_TYPED_DIR
}
typeset -ag precmd_functions
precmd_functions+=(_mead_type)
RC
    export MEAD_TYPED_LINE=` + q + ` MEAD_TYPED_DIR="$dir" MEAD_ORIG_ZDOTDIR="${ZDOTDIR:-}"
    ZDOTDIR="$dir" exec "$SHELL" -il
    ;;
  *)
    rm -rf -- "$dir"
    printf %s ` + q + ` | pbcopy
    echo "Copied to the clipboard. Paste it and press Return to run it:"
    echo
    echo ` + q + `
    echo
    exec "$SHELL" -l
    ;;
esac
`
}

// openTerminalWith writes the script and has macOS open it in Terminal.
func openTerminalWith(line string) error {
	dir, err := os.MkdirTemp("", "mead-open-")
	if err != nil {
		return err
	}
	path := filepath.Join(dir, "mead-command.command")
	if err := os.WriteFile(path, []byte(terminalScript(line)), 0o700); err != nil {
		_ = os.RemoveAll(dir)
		return err
	}
	if err := exec.Command("open", "-a", "Terminal", path).Run(); err != nil {
		_ = os.RemoveAll(dir)
		return err
	}
	return nil
}
