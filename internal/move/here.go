package move

import (
	"context"
	"path"
	"strings"

	"mead/internal/brew"
	"mead/internal/store"
)

// Inputs is what a plan needs to know about this Mac.
type Inputs struct {
	Pkgs  []brew.BrewPackage
	Taps  []string
	Avail func(formulae, casks []string) (map[string]brew.PackageAvailability, error)
	Mine  store.UserData
	Arch  string
}

// PlanFor is NewPlan with the lookups done. Pure apart from the Avail call.
func PlanFor(b *Bundle, in Inputs) (Plan, error) {
	installed := map[string]bool{}
	for _, p := range in.Pkgs {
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
	for _, t := range in.Taps {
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
	avail := map[string]Avail{}
	if len(formulae)+len(casks) > 0 {
		got, err := in.Avail(formulae, casks)
		if err != nil {
			return Plan{}, err
		}
		for k, v := range got {
			avail[k] = Avail{Missing: v.Missing, Disabled: v.Disabled, NeedsArch: v.NeedsArch}
		}
	}
	return NewPlan(b, Env{Arch: in.Arch, Installed: installed, Tapped: tapped, Avail: avail, Mine: in.Mine}), nil
}

// PlanHere works out what installing the bundle's Brewfile would do on this
// Mac, asking Homebrew what is installed, tapped and available. It changes
// nothing.
func PlanHere(ctx context.Context, b *Bundle, mine store.UserData, arch string) (Plan, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return Plan{}, err
	}
	taps, err := brew.Taps(ctx)
	if err != nil {
		return Plan{}, err
	}
	names := make([]string, len(taps))
	for i, t := range taps {
		names[i] = t.Name
	}
	return PlanFor(b, Inputs{
		Pkgs: pkgs, Taps: names, Mine: mine, Arch: arch,
		Avail: func(f, c []string) (map[string]brew.PackageAvailability, error) {
			return brew.CheckAvailability(ctx, f, c)
		},
	})
}
