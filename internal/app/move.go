package app

import (
	"context"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"mead/internal/brew"
	"mead/internal/move"
	"mead/internal/store"
)

// ---- Move to a new Mac: one zip with the Brewfile and mead's own data ----

// MoveExportSummary is what an export would hold, for the screen to list
// before the user saves anything.
type MoveExportSummary struct {
	Favorites int `json:"favorites"`
	Tagged    int `json:"tagged"`
	Notes     int `json:"notes"`
	Held      int `json:"held"`
	Pins      int `json:"pins"`
	Services  int `json:"services"`
	Formulae  int `json:"formulae"`
	Casks     int `json:"casks"`
	Taps      int `json:"taps"`
}

// pinsOf lists the pinned formulae and casks.
func pinsOf(pkgs []brew.BrewPackage) []move.PinRef {
	pins := []move.PinRef{}
	for _, p := range pkgs {
		if p.Installed && p.Pinned {
			pins = append(pins, move.PinRef{Name: p.Name, Cask: p.IsCask})
		}
	}
	return pins
}

// runningServices lists the services that are running now.
func runningServices(services []brew.Service) []string {
	names := []string{}
	for _, s := range services {
		if s.Running || s.Status == "started" {
			names = append(names, s.Name)
		}
	}
	return names
}

// moveData reads the data an export carries.
func (a *App) moveData(ctx context.Context) (move.Data, []brew.BrewPackage, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return move.Data{}, nil, err
	}
	// Services are a nice-to-have: without them the export still works.
	services, _ := brew.Services(ctx)
	return move.DataFrom(a.store.Snapshot(), pinsOf(pkgs), runningServices(services)), pkgs, nil
}

// MoveExportSummary counts what an export would hold.
func (a *App) MoveExportSummary() (MoveExportSummary, error) {
	d, pkgs, err := a.moveData(a.ctx)
	if err != nil {
		return MoveExportSummary{}, err
	}
	s := MoveExportSummary{
		Favorites: len(d.Favorites), Tagged: len(d.Tags), Notes: len(d.Notes), Held: len(d.Held),
		Pins: len(d.Pins), Services: len(d.Services),
	}
	for _, p := range pkgs {
		if !p.InstalledOnRequest && !p.IsCask {
			continue
		}
		if p.IsCask {
			s.Casks++
		} else {
			s.Formulae++
		}
	}
	if taps, err := brew.Taps(a.ctx); err == nil {
		for _, t := range taps {
			if t.Name != "homebrew/core" && t.Name != "homebrew/cask" {
				s.Taps++
			}
		}
	}
	return s, nil
}

// ExportMoveBundle saves a bundle of this Mac's Brewfile (leaving out the
// entry types in without) and, if includeData is set, mead's data. It returns
// the path the user chose, or "" if they cancelled.
func (a *App) ExportMoveBundle(without []string, includeData bool) (string, error) {
	args, err := brew.BundleDumpArgs(without)
	if err != nil {
		return "", err
	}
	brewfile, err := brew.RunBrew(a.ctx, args...)
	if err != nil {
		return "", err
	}
	b := move.Bundle{Brewfile: brewfile}
	if includeData {
		if b.Data, _, err = a.moveData(a.ctx); err != nil {
			return "", err
		}
	}
	b.Manifest = move.NewManifest(Version, move.ThisArch(runtime.GOARCH), includeData)
	return saveMoveBundle(b)
}

// saveMoveBundle asks where to save the bundle and writes it.
func saveMoveBundle(b move.Bundle) (string, error) {
	// Checked before the dialog, so nobody picks a place for a file that can't be made.
	if _, err := move.Marshal(b); err != nil {
		return "", err
	}
	dest, err := askSavePath("Move to a new Mac", "mead-move.zip")
	if err != nil || dest == "" {
		return "", err
	}
	if !strings.EqualFold(filepath.Ext(dest), ".zip") {
		dest += ".zip"
	}
	// The file is the user's own explicit output, so it's written in dry run too.
	if err := move.WriteFile(dest, b); err != nil {
		return "", err
	}
	return dest, nil
}

// PickMoveBundle opens the file picker for a bundle.
func (a *App) PickMoveBundle() (string, error) {
	return askOpenPath("Select a mead bundle")
}

// moveInputs is what the plan needs to know about this Mac.
type moveInputs struct {
	pkgs  []brew.BrewPackage
	taps  []string
	avail func(formulae, casks []string) (map[string]brew.PackageAvailability, error)
	mine  store.UserData
	arch  string
}

// planMove is NewPlan with the lookups done. Pure apart from the avail call.
func planMove(b *move.Bundle, in moveInputs) (move.Plan, error) {
	installed := map[string]bool{}
	for _, p := range in.pkgs {
		if !p.Installed {
			continue
		}
		for _, n := range []string{p.Name, p.FullName} {
			if n != "" {
				installed[store.PkgKey(strings.ToLower(n), p.IsCask)] = true
			}
		}
	}
	tapped := map[string]bool{}
	for _, t := range in.taps {
		tapped[strings.ToLower(t)] = true
	}
	// Ask about each package that isn't installed and comes from Homebrew's own taps.
	var formulae, casks []string
	for _, e := range brew.ParseBrewfile(b.Brewfile) {
		if e.Kind != "brew" && e.Kind != "cask" {
			continue
		}
		name := e.Name
		if strings.Contains(name, "/") {
			if !strings.HasPrefix(name, "homebrew/core/") && !strings.HasPrefix(name, "homebrew/cask/") {
				continue
			}
			name = path.Base(name)
		}
		if installed[store.PkgKey(strings.ToLower(name), e.Kind == "cask")] {
			continue
		}
		if e.Kind == "cask" {
			casks = append(casks, name)
		} else {
			formulae = append(formulae, name)
		}
	}
	avail := map[string]move.Avail{}
	if len(formulae)+len(casks) > 0 {
		got, err := in.avail(formulae, casks)
		if err != nil {
			return move.Plan{}, err
		}
		for k, v := range got {
			avail[k] = move.Avail{Missing: v.Missing, Disabled: v.Disabled, NeedsArch: v.NeedsArch}
		}
	}
	return move.NewPlan(b, move.Env{Arch: in.arch, Installed: installed, Tapped: tapped, Avail: avail, Mine: in.mine}), nil
}

func (a *App) planMoveFile(ctx context.Context, file string) (*move.Bundle, move.Plan, error) {
	b, err := move.ReadFile(file)
	if err != nil {
		return nil, move.Plan{}, err
	}
	plan, err := a.planMoveBundle(ctx, b)
	return b, plan, err
}

// planMoveBundle works out what installing the bundle's Brewfile would do here.
func (a *App) planMoveBundle(ctx context.Context, b *move.Bundle) (move.Plan, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return move.Plan{}, err
	}
	taps, err := brew.Taps(ctx)
	if err != nil {
		return move.Plan{}, err
	}
	names := make([]string, len(taps))
	for i, t := range taps {
		names[i] = t.Name
	}
	return planMove(b, moveInputs{
		pkgs: pkgs, taps: names, mine: a.store.Snapshot(), arch: move.ThisArch(runtime.GOARCH),
		avail: func(f, c []string) (map[string]brew.PackageAvailability, error) {
			return brew.CheckAvailability(ctx, f, c)
		},
	})
}

// PreviewMoveBundle says what importing the bundle at file would do. It
// changes nothing.
func (a *App) PreviewMoveBundle(file string) (*move.Plan, error) {
	_, plan, err := a.planMoveFile(a.ctx, file)
	if err != nil {
		return nil, err
	}
	return &plan, nil
}

// MoveBundleSummary lists what the bundle at file holds, without notes or tags.
func (a *App) MoveBundleSummary(file string) (*move.Summary, error) {
	b, err := move.ReadFile(file)
	if err != nil {
		return nil, err
	}
	s := move.Summarize(b)
	return &s, nil
}

// MergeMoveData adds the bundle's favorites, tags, notes, held updates and
// settings to this Mac's. It removes nothing.
func (a *App) MergeMoveData(file string) error {
	b, err := move.ReadFile(file)
	if err != nil {
		return err
	}
	if !b.Manifest.HasData {
		return fmt.Errorf("that bundle has no mead data")
	}
	return a.store.Update(func(u *store.UserData) { move.Apply(b.Data, u) })
}

// moveDirPrefix names the folders the install Brewfiles are written to.
const moveDirPrefix = "mead-move-"

// writeMoveBrewfile saves the Brewfile to run into a private folder and
// removes the ones left from earlier days.
func writeMoveBrewfile(text string) (string, error) {
	tmp := os.TempDir()
	if old, _ := filepath.Glob(filepath.Join(tmp, moveDirPrefix+"*")); len(old) > 0 {
		for _, d := range old {
			if st, err := os.Stat(d); err == nil && time.Since(st.ModTime()) > 24*time.Hour {
				_ = os.RemoveAll(d)
			}
		}
	}
	dir, err := os.MkdirTemp(tmp, moveDirPrefix+"*")
	if err != nil {
		return "", err
	}
	file := filepath.Join(dir, "Brewfile")
	if err := os.WriteFile(file, []byte(text), 0o600); err != nil {
		return "", err
	}
	return file, nil
}

// ImportMoveBundle installs what the bundle lists that this Mac lacks, as one
// job. The plan is made again here, not taken from the screen, so what runs is
// what the checked Brewfile says. Packages already installed stay at their
// version unless upgrade is set.
func (a *App) ImportMoveBundle(file string, upgrade bool) string {
	_, plan, err := a.planMoveFile(a.ctx, file)
	if err != nil {
		return a.jobs.Fail(moveTitle, err.Error())
	}
	return a.startMoveInstall(plan, upgrade)
}

const moveTitle = "Move to a new Mac"

// startMoveInstall runs the plan's checked Brewfile as one job.
func (a *App) startMoveInstall(plan move.Plan, upgrade bool) string {
	return a.startPlanInstall(moveTitle, plan, upgrade)
}

// startPlanInstall runs a plan's checked Brewfile as one job with the title.
func (a *App) startPlanInstall(title string, plan move.Plan, upgrade bool) string {
	if len(plan.Install) == 0 && len(plan.Other) == 0 && len(plan.TapsToAdd) == 0 {
		return a.jobs.Fail(title, "there is nothing to install")
	}
	brewfile, err := writeMoveBrewfile(plan.InstallBrewfile)
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	return a.jobs.Start(title, brew.BundleInstallArgs(brewfile, upgrade)...)
}

// FinishMoveBundle pins the packages and starts the services the bundle
// recorded, for what is installed now. It returns the ids of the jobs it
// started. The screen calls it once the install job has succeeded.
func (a *App) FinishMoveBundle(file string, pins, services bool) ([]string, error) {
	b, err := move.ReadFile(file)
	if err != nil {
		return nil, err
	}
	have, err := brew.ListInstalled(a.ctx)
	if err != nil {
		return nil, err
	}
	return a.finishMove(b.Data, have, pins, services), nil
}

// finishMove starts the follow-up jobs, from the installed packages.
func (a *App) finishMove(d move.Data, have []brew.BrewPackage, pins, services bool) []string {
	installed := map[string]bool{}
	for _, p := range have {
		if p.Installed {
			installed[store.PkgKey(p.Name, p.IsCask)] = true
		}
	}
	ids := []string{}
	if pins {
		var formulae, casks []string
		for _, p := range d.Pins {
			if !installed[store.PkgKey(p.Name, p.Cask)] || brew.ValidName(p.Name) != nil {
				continue
			}
			if p.Cask {
				casks = append(casks, p.Name)
			} else {
				formulae = append(formulae, p.Name)
			}
		}
		if len(formulae) > 0 {
			ids = append(ids, a.jobs.Start("Pin "+strings.Join(formulae, ", "), append([]string{"pin"}, formulae...)...))
		}
		if len(casks) > 0 {
			ids = append(ids, a.jobs.Start("Pin "+strings.Join(casks, ", "), append([]string{"pin", "--cask"}, casks...)...))
		}
	}
	if services {
		for _, s := range d.Services {
			if installed[store.PkgKey(s, false)] && brew.ValidName(s) == nil {
				ids = append(ids, a.jobs.Start("Start service "+s, "services", "start", s))
			}
		}
	}
	return ids
}
