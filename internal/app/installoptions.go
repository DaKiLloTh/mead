package app

import (
	"fmt"
	"strings"

	"mead/internal/brew"
	"mead/internal/store"
)

// optionsCommandArgs is the brew command for an install or reinstall with the
// chosen options: the verb, the cask flags, the options, then the name. It is
// the one place that builds it, for the job and for the command shown before it.
func optionsCommandArgs(command, name string, isCask bool, caskAppDir string, options []string) ([]string, error) {
	if err := brew.ValidName(name); err != nil {
		return nil, err
	}
	flags, err := brew.OptionFlags(command, isCask, options)
	if err != nil {
		return nil, err
	}
	args := []string{command}
	if isCask {
		args = append(args, caskFlagsFor(caskAppDir)...)
	}
	args = append(args, flags...)
	return append(args, name), nil
}

// InstallWith installs a package with brew options the person chose, such as
// building from source. The options are checked against a fixed list per
// command, and remembered for this package.
func (a *App) InstallWith(name string, isCask bool, options []string) string {
	return a.runWithOptions("install", "Install", name, isCask, options)
}

// ReinstallWith reinstalls a package with brew options the person chose.
func (a *App) ReinstallWith(name string, isCask bool, options []string) string {
	return a.runWithOptions("reinstall", "Reinstall", name, isCask, options)
}

func (a *App) runWithOptions(command, verb, name string, isCask bool, options []string) string {
	title := fmt.Sprintf("%s %s", verb, name)
	args, err := optionsCommandArgs(command, name, isCask, a.store.CaskAppDir(), options)
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	// Only a valid set is remembered, and none forgets the last one.
	if clean, err := brew.CleanOptionIDs(command, isCask, options); err == nil {
		_ = a.store.SetInstallOptions(store.InstallOptionsKey(command, name, isCask), clean)
	}
	if flags, _ := brew.OptionFlags(command, isCask, options); len(flags) > 0 {
		title += " (" + strings.Join(flags, " ") + ")"
	}
	return a.jobs.StartTracked(title, a.record(command, name, isCask), args...)
}

// InstallOptionChoices are the options that can be added to "install" or
// "reinstall" of a formula or a cask.
func (a *App) InstallOptionChoices(command string, isCask bool) []brew.InstallOption {
	return brew.OptionsFor(command, isCask)
}

// InstallCommandLine is the exact command an install or reinstall with these
// options runs, for the confirm to show.
func (a *App) InstallCommandLine(command, name string, isCask bool, options []string) (string, error) {
	args, err := optionsCommandArgs(command, name, isCask, a.store.CaskAppDir(), options)
	if err != nil {
		return "", err
	}
	return brew.CommandLine(args), nil
}

// SavedInstallOptions are the options last used for this package, or none.
func (a *App) SavedInstallOptions(command, name string, isCask bool) []string {
	saved := a.store.InstallOptions(store.InstallOptionsKey(command, name, isCask))
	// Drop anything the list no longer allows, so an old entry can't fail an install.
	var valid []string
	for _, id := range saved {
		if _, err := brew.OptionFlags(command, isCask, []string{id}); err == nil {
			valid = append(valid, id)
		}
	}
	clean, err := brew.CleanOptionIDs(command, isCask, valid)
	if err != nil || clean == nil {
		return []string{}
	}
	return clean
}

// ForgetInstallOptions clears the options remembered for this package.
func (a *App) ForgetInstallOptions(command, name string, isCask bool) error {
	return a.store.SetInstallOptions(store.InstallOptionsKey(command, name, isCask), nil)
}
