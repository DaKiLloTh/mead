package brew

import (
	"context"
	"fmt"
	"slices"
)

// bundleDumpTypes are the entry types `brew bundle dump` can leave out.
var bundleDumpTypes = []BundleEntryType{
	BundleEntryFormula, BundleEntryCask, BundleEntryTap, BundleEntryMas, BundleEntryVSCode, BundleEntryGo,
	BundleEntryCargo, BundleEntryUv, BundleEntryFlatpak, BundleEntryWinget, BundleEntryKrew, BundleEntryNpm,
}

// BundleDumpArgs prints a Brewfile of everything installed, without the given
// entry types.
func BundleDumpArgs(without []string) ([]string, error) {
	args := []string{"bundle", "dump", "--force", "--file=-"}
	for _, t := range without {
		if !slices.Contains(bundleDumpTypes, BundleEntryType(t)) {
			return nil, fmt.Errorf("unknown Brewfile entry type %q", t)
		}
		args = append(args, "--no-"+t)
	}
	return args, nil
}

// bundleReadTypes are the entry types a silent read of what is installed may
// ask for: Homebrew's own state, and the App Store apps `mas list` shows. Every
// other type makes brew run another package manager (cargo, uv, npm, go and so
// on), or open VS Code, and a shim there can download things on first use.
var bundleReadTypes = []BundleEntryType{BundleEntryFormula, BundleEntryCask, BundleEntryTap, BundleEntryMas}

// BundleReadArgs reads what is installed for mead's own use (snapshots and
// comparing with one). It never runs a package manager other than Homebrew,
// apart from `mas list`. Exports the user chose types for use BundleDumpArgs.
func BundleReadArgs() []string {
	args, _ := BundleReadArgsWithout(nil)
	return args
}

// BundleReadArgsWithout is BundleReadArgs that also leaves out the given types.
func BundleReadArgsWithout(without []string) ([]string, error) {
	all := slices.Clone(without)
	for _, t := range bundleDumpTypes {
		if !slices.Contains(bundleReadTypes, t) && !slices.Contains(all, string(t)) {
			all = append(all, string(t))
		}
	}
	return BundleDumpArgs(all)
}

// ReadBrewfile is the Brewfile of what is installed, read the way mead reads
// it for itself (see BundleReadArgs).
func ReadBrewfile(ctx context.Context) (string, error) {
	return RunBrew(ctx, BundleReadArgs()...)
}

// BundleInstallArgs installs what a Brewfile lists. brew upgrades what's
// already installed unless told not to.
func BundleInstallArgs(path string, upgrade bool) []string {
	args := []string{"bundle", "install", "--file=" + path}
	if !upgrade {
		args = append(args, "--no-upgrade")
	}
	return args
}

// BrewfileVulnsArgs checks the formulae a Brewfile lists for known
// vulnerabilities. Casks aren't covered.
func BrewfileVulnsArgs(path string) []string {
	return []string{"vulns", "--brewfile=" + path}
}
