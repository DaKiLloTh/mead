package app

import (
	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/brew"
	"mead/internal/trytool"
)

// tryRunner is what runs tries, made the first time it's needed. Tests set
// it to a runner with a fake brew.
func (a *App) tryRunner() *trytool.Runner {
	a.tryOnce.Do(func() {
		if a.try == nil {
			a.try = trytool.NewRunner(func(name string, data ...any) {
				if app := application.Get(); app != nil {
					app.Event.Emit(name, data...)
				}
			})
		}
	})
	return a.try
}

func tryPlan(name, command, argLine string, allowNetwork bool) (trytool.Plan, error) {
	args, err := trytool.SplitArgs(argLine)
	if err != nil {
		return trytool.Plan{}, err
	}
	return trytool.Build(name, command, args, allowNetwork)
}

// TryPlan is the exact command that trying a formula would run, for the Try
// it panel to show before the person presses Run. command is the program in
// the formula, and empty means one named like the formula. argLine is the
// arguments as typed, split into words without a shell. It runs nothing.
func (a *App) TryPlan(name, command, argLine string, allowNetwork bool) (trytool.Plan, error) {
	return tryPlan(name, command, argLine, allowNetwork)
}

// TryRun runs one command from a formula with brew exec, which installs the
// formula first if it isn't, and sends its output as try:output events and
// its end as try:done, both with id. Only the Run button calls it. One try
// runs at a time, for at most a minute (more to install first) and 256 KB of
// output.
func (a *App) TryRun(id, name, command, argLine string, allowNetwork bool) error {
	plan, err := tryPlan(name, command, argLine, allowNetwork)
	if err != nil {
		return err
	}
	return a.tryRunner().Start(a.previewContext(), id, plan)
}

// TryCancel stops the try with id. The panel calls it when it closes.
func (a *App) TryCancel(id string) bool {
	return a.tryRunner().Cancel(id)
}

// TryCommands says which program Try it should fill in for a formula. For an
// installed formula it reads the programs the formula provides, so the panel
// can offer them. For one that isn't installed it can only guess, and says so.
// It runs nothing from the formula.
func (a *App) TryCommands(name string) (trytool.CommandChoices, error) {
	if err := brew.ValidName(name); err != nil {
		return trytool.CommandChoices{}, err
	}
	return a.tryRunner().Commands(a.previewContext(), name), nil
}
