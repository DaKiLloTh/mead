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

// TestCaskroomEnv names a folder holding a fake Caskroom and Applications
// folder (<dir>/Caskroom, <dir>/Applications, <dir>/receipts), which the check
// and Remove entry use in place of Homebrew's. It lets a test drive the real
// app against casks it made up, so nothing real is read or removed. Like
// MEAD_DRY_RUN, only the server build and go test honour it.
const TestCaskroomEnv = "MEAD_TEST_CASKROOM"

// caskroomRoot is the Caskroom the check reads and Remove entry changes.
func (a *App) caskroomRoot(ctx context.Context) (string, error) {
	if a.caskroom != "" {
		return a.caskroom, nil
	}
	if dir := os.Getenv(TestCaskroomEnv); dryrun.Honoured() && filepath.IsAbs(dir) {
		return filepath.Join(filepath.Clean(dir), "Caskroom"), nil
	}
	return brew.CaskroomPath(ctx)
}

func (a *App) checkCasks(ctx context.Context) (brew.CaskCheck, error) {
	root, err := a.caskroomRoot(ctx)
	if err != nil {
		return brew.CaskCheck{}, err
	}
	opt := brew.DefaultCaskCheckOptions(ctx, a.store.CaskAppDir(), a.store.SkippedCasks())
	if dir := os.Getenv(TestCaskroomEnv); a.caskroom == "" && dryrun.Honoured() && filepath.IsAbs(dir) {
		dir = filepath.Clean(dir)
		opt.AppDir, opt.AppDirs = filepath.Join(dir, "Applications"), []string{filepath.Join(dir, "Applications")}
		opt.ReceiptsDir = filepath.Join(dir, "receipts")
	}
	if a.caskCheckOptions != nil {
		a.caskCheckOptions(&opt)
	}
	return brew.CheckCaskroom(root, opt), nil
}

// RemoveCaskEntry removes Homebrew's record of a cask whose app updated itself
// under a new name, and nothing else. The app stays where it is and keeps its
// own updates, and brew isn't run, so the cask's uninstall steps don't. It
// removes Caskroom/<name> only when that folder holds nothing but Homebrew's
// own record (.metadata and symlinks), and only for a cask the check still
// finds renamed. It runs as a job, after a snapshot of what is installed.
func (a *App) RemoveCaskEntry(name string) string {
	title := "Remove Homebrew's entry for " + name
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	ctx, cancel := context.WithTimeout(a.previewContext(), 45*time.Second)
	defer cancel()
	res, err := a.checkCasks(ctx)
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	var issue *brew.CaskIssue
	for i := range res.Issues {
		if res.Issues[i].Name == name {
			issue = &res.Issues[i]
		}
	}
	switch {
	case issue == nil || issue.Kind != brew.CaskRenamed:
		return a.jobs.Fail(title, name+" is no longer a cask whose app was renamed, so nothing was removed.")
	case !issue.CanRemoveEntry:
		return a.jobs.Fail(title, name+" has "+issue.EntryBlocker+" in Homebrew's folder, which is more than its record, so nothing was removed.")
	}
	root, err := a.caskroomRoot(ctx)
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	dir := filepath.Join(root, name)
	return a.jobs.StartTask(title, "remove "+dir, "remove the Caskroom entry for "+name, a.record("remove entry", name, true),
		func(out func(string)) error {
			if err := brew.RemoveCaskEntry(root, name); err != nil {
				return err
			}
			out("Removed " + dir + ". " + issue.RenamedTo + " was not touched.")
			return nil
		})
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
