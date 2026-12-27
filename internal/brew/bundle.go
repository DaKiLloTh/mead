package brew

import (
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
