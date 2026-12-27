package brew

// Greedy says which casks to include that brew leaves out of upgrades and
// the outdated list: ones that update themselves (auto_updates true) and ones
// whose version is :latest.
type Greedy struct {
	AutoUpdates bool `json:"autoUpdates"`
	Latest      bool `json:"latest"`
}

// Flags returns the brew flags for it.
func (g Greedy) Flags() []string {
	var flags []string
	if g.AutoUpdates {
		flags = append(flags, "--greedy-auto-updates")
	}
	if g.Latest {
		flags = append(flags, "--greedy-latest")
	}
	return flags
}

// UpgradeAllCommands returns the brew commands that upgrade everything in
// outdated except snoozed packages, or none if there's nothing left to do.
// caskAppDir is the custom app folder from Settings, or "".
//
// With nothing snoozed that's a plain `brew upgrade`. Otherwise the rest are
// named, with formulae and casks in separate commands because a name can
// belong to both. A snoozed package can still be upgraded if one of the others
// depends on the new version, or it depends on one of them.
func UpgradeAllCommands(outdated []OutdatedPackage, snoozed func(name string, isCask bool) bool, greedy Greedy, caskAppDir string) [][]string {
	caskFlags := greedy.Flags()
	if caskAppDir != "" {
		caskFlags = append(caskFlags, "--appdir="+caskAppDir)
	}

	formulae := []string{"upgrade", "--formula"}
	casks := append([]string{"upgrade", "--cask"}, caskFlags...)
	noFormulae, noCasks := len(formulae), len(casks)
	anySnoozed := false
	for _, p := range outdated {
		switch {
		case snoozed(p.Name, p.IsCask):
			anySnoozed = true
		case p.Pinned: // brew reports an error when a pinned package is named
		case p.IsCask:
			casks = append(casks, p.Name)
		default:
			formulae = append(formulae, p.Name)
		}
	}
	if !anySnoozed {
		return [][]string{append([]string{"upgrade"}, caskFlags...)}
	}

	var cmds [][]string
	if len(formulae) > noFormulae {
		cmds = append(cmds, formulae)
	}
	if len(casks) > noCasks {
		cmds = append(cmds, casks)
	}
	return cmds
}
