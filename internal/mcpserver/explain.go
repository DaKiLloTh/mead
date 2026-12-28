package mcpserver

import (
	"slices"
	"strings"

	"mead/internal/brew"
	"mead/internal/security"
	"mead/internal/store"
)

// Plan is what upgrading everything would do.
type Plan struct {
	// Upgrades is what would be upgraded, vulnerable ones first.
	Upgrades []PlanItem `json:"upgrades"`
	// AlsoChanges comes along with them, such as a new dependency.
	AlsoChanges []PlanItem `json:"alsoChanges,omitempty"`
	Download    string     `json:"download,omitempty"`
	// LeftOut is outdated but not upgraded, with the reason.
	LeftOut []LeftOut `json:"leftOut,omitempty"`
	// BrewSaid is Homebrew's own text, when it couldn't be read as a plan.
	BrewSaid string `json:"brewSaid,omitempty"`
	// VulnerabilitiesUnknown says the vulnerability check couldn't run.
	VulnerabilitiesUnknown string `json:"vulnerabilitiesUnknown,omitempty"`
	// RunningApps are apps of casks in the upgrade that are open now.
	RunningApps []RunningApp `json:"runningApps,omitempty"`
}

// RunningApp is an open app that an upgrade would replace.
type RunningApp struct {
	Name string `json:"name"`
	Cask string `json:"cask"`
}

// DuplicatesAnswer is what is installed twice.
type DuplicatesAnswer struct {
	Groups []brew.DuplicateGroup `json:"groups"`
}

type PlanItem struct {
	Name string `json:"name"`
	From string `json:"from,omitempty"`
	To   string `json:"to"`
	Size string `json:"size,omitempty"`
	// Snoozed means the user is waiting for this one, but another upgrade needs it.
	Snoozed    bool     `json:"snoozed,omitempty"`
	Advisories []string `json:"advisories,omitempty"`
}

type LeftOut struct {
	Name   string `json:"name"`
	Cask   bool   `json:"cask,omitempty"`
	Reason string `json:"reason"`
}

const (
	reasonSnoozed = "snoozed: the user chose to wait for this one"
	reasonPinned  = "pinned: the user keeps it at this version"
	reasonHeld    = "on hold: the user waits a few days before new versions count as ready"
)

// leftOut is what an upgrade of everything skips.
func leftOut(outdated []brew.OutdatedPackage, data store.UserData) []LeftOut {
	out := []LeftOut{}
	for _, p := range outdated {
		switch {
		case store.SnoozeActive(data.Snoozed[store.PkgKey(p.Name, p.IsCask)]):
			out = append(out, LeftOut{Name: p.Name, Cask: p.IsCask, Reason: reasonSnoozed})
		case p.Pinned:
			out = append(out, LeftOut{Name: p.Name, Cask: p.IsCask, Reason: reasonPinned})
		case p.HeldDays > 0:
			out = append(out, LeftOut{Name: p.Name, Cask: p.IsCask, Reason: reasonHeld})
		}
	}
	return out
}

// planFrom turns brew's plan into the answer, with advisories by package name.
func planFrom(p brew.UpgradePlan, skipped []LeftOut, advisories map[string][]string) Plan {
	item := func(u brew.PlannedUpgrade) PlanItem {
		short := u.Name[strings.LastIndex(u.Name, "/")+1:]
		return PlanItem{Name: u.Name, From: u.From, To: u.To, Size: u.Size, Snoozed: u.Snoozed, Advisories: advisories[short]}
	}
	plan := Plan{Upgrades: []PlanItem{}, Download: p.Download, LeftOut: skipped, BrewSaid: p.Raw}
	for _, u := range p.Packages {
		plan.Upgrades = append(plan.Upgrades, item(u))
	}
	for _, u := range p.Needed {
		plan.AlsoChanges = append(plan.AlsoChanges, item(u))
	}
	slices.SortStableFunc(plan.Upgrades, func(a, b PlanItem) int { return likelier(len(a.Advisories) > 0, len(b.Advisories) > 0) })
	return plan
}

// likelier sorts true before false.
func likelier(a, b bool) int {
	switch {
	case a == b:
		return 0
	case a:
		return -1
	default:
		return 1
	}
}

// AppCheck is who signed an app and what macOS thinks of it.
type AppCheck struct {
	Name string `json:"name"`
	// Installed means this is the copy on the Mac. Otherwise mead downloaded
	// it to Homebrew's cache to check it, without installing or opening it.
	Installed bool   `json:"installed"`
	Signed    bool   `json:"signed"`
	SignedBy  string `json:"signedBy,omitempty"`
	TeamID    string `json:"teamId,omitempty"`
	Notarized bool   `json:"notarized"`
	// GatekeeperAccepts is whether macOS would open it.
	GatekeeperAccepts bool   `json:"gatekeeperAccepts"`
	Gatekeeper        string `json:"gatekeeper,omitempty"`
	Download          string `json:"download,omitempty"`
	// CouldntCheck says why mead couldn't check it. The other fields mean
	// nothing then: it's not a finding that the app is unsigned.
	CouldntCheck string `json:"couldntCheck,omitempty"`
}

func installedAppCheck(name string, s *security.SecurityInfo) AppCheck {
	return AppCheck{
		Name: name, Installed: true, Signed: s.Signed, SignedBy: s.Authority, TeamID: s.TeamID,
		Notarized: strings.Contains(s.Assessment, "Notarized"), GatekeeperAccepts: s.GatekeeperOK, Gatekeeper: s.Assessment,
	}
}

func downloadedAppCheck(name string, s *security.PreInstallSecurityInfo) AppCheck {
	c := AppCheck{
		Name: name, Signed: s.Signed, SignedBy: s.Authority, TeamID: s.TeamID, Notarized: s.Notarized,
		GatekeeperAccepts: s.GatekeeperOK, Gatekeeper: s.Assessment, Download: s.DownloadSizeHuman,
	}
	if s.Unsupported {
		c.CouldntCheck = s.Note
		if c.CouldntCheck == "" {
			c.CouldntCheck = "mead couldn't find an app to check in the download"
		}
	}
	return c
}

// WhyInstalled is why a package is on this Mac.
type WhyInstalled struct {
	Name      string `json:"name"`
	Cask      bool   `json:"cask,omitempty"`
	Installed bool   `json:"installed"`
	// AskedFor means the user installed it, not as a dependency.
	AskedFor bool `json:"askedFor"`
	// NeededBy is the installed formulae that use it.
	NeededBy     []string `json:"neededBy"`
	Dependencies []string `json:"dependencies,omitempty"`
	Note         string   `json:"note,omitempty"`
}

func whyInstalled(p *brew.BrewPackage, neededBy []string, data store.UserData) WhyInstalled {
	return WhyInstalled{
		Name: p.Name, Cask: p.IsCask, Installed: p.Installed, AskedFor: p.IsCask || p.InstalledOnRequest,
		NeededBy: neededBy, Dependencies: p.Dependencies, Note: data.Notes[store.PkgKey(p.Name, p.IsCask)],
	}
}

// DiskUsage is what Homebrew is using, and what cleaning up would free.
type DiskUsage struct {
	Largest       []Size `json:"largest"`
	DownloadCache string `json:"downloadCache"`
	// CleanupWouldFree is old versions and downloads that brew cleanup removes.
	CleanupWouldFree string `json:"cleanupWouldFree,omitempty"`
}

type Size struct {
	Name string `json:"name"`
	Cask bool   `json:"cask,omitempty"`
	Size string `json:"size"`
}

func diskUsage(largest []brew.PackageSize, cache *brew.CacheInfo, freed string) DiskUsage {
	d := DiskUsage{Largest: []Size{}, CleanupWouldFree: freed}
	if cache != nil {
		d.DownloadCache = cache.SizeHuman
	}
	for _, p := range largest {
		d.Largest = append(d.Largest, Size{Name: p.Name, Cask: p.IsCask, Size: p.SizeHuman})
	}
	return d
}

// Leftover is something a removed app left in the user's Library.
type Leftover struct {
	Name string `json:"name"`
	Kind string `json:"kind"`
	Size string `json:"size"`
	Path string `json:"path"`
}

func leftovers(items []security.LeftoverItem) []Leftover {
	out := []Leftover{}
	for _, i := range items {
		out = append(out, Leftover{Name: i.Name, Kind: string(i.Kind), Size: i.SizeHuman, Path: i.Path})
	}
	return out
}
