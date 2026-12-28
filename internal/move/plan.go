package move

import (
	"path"
	"slices"
	"sort"
	"strings"

	"mead/internal/brew"
	"mead/internal/store"
)

// Why a package is left out of the install.
const (
	SkipIntelOnly   = "intelOnly"
	SkipArmOnly     = "armOnly"
	SkipDisabled    = "disabled"
	SkipUnavailable = "unavailable"
)

// Avail is what Homebrew says about one package on this Mac.
type Avail struct {
	// Missing is true when Homebrew has no such formula or cask.
	Missing  bool
	Disabled bool
	// NeedsArch is "arm64" or "x86_64" when the package runs on only one.
	NeedsArch string
}

// Env is this Mac, as the plan needs to see it.
type Env struct {
	// Arch is this Mac's CPU: "arm64" or "x86_64".
	Arch string
	// Installed has the store key of every installed package, by name and full name.
	Installed map[string]bool
	// Tapped has the lowercase names of the taps this Mac has.
	Tapped map[string]bool
	// Avail answers by store key. A package it has no answer for is taken as available.
	Avail map[string]Avail
	// Mine is mead's data on this Mac now.
	Mine store.UserData
}

// Item is one package or app.
type Item struct {
	Name string `json:"name"`
	Cask bool   `json:"cask"`
	// Tap is set for a package from a tap other than Homebrew's own.
	Tap string `json:"tap"`
}

// Skipped is a package the install leaves out, and why.
type Skipped struct {
	Item
	Reason string `json:"reason"`
}

// Merge is what mead's data would change here. It adds and fills in; it
// never removes or overwrites something already on this Mac, except the
// settings, which the bundle sets.
type Merge struct {
	Favorites int `json:"favorites"`
	Tags      int `json:"tags"`
	Notes     int `json:"notes"`
	// NotesKept counts notes this Mac already has that differ from the bundle's. They stay.
	NotesKept int `json:"notesKept"`
	Held      int `json:"held"`
	// Settings names the settings the bundle changes here.
	Settings []string `json:"settings"`
}

// Plan is what importing a bundle would do on this Mac.
type Plan struct {
	Manifest Manifest `json:"manifest"`
	// Install are the formulae and casks to install, in the Brewfile's order.
	Install []Item `json:"install"`
	// Present are already installed here.
	Present []Item    `json:"present"`
	Skipped []Skipped `json:"skipped"`
	// TapsToAdd are taps this Mac lacks, from the Brewfile or implied by a package's name.
	TapsToAdd   []string `json:"tapsToAdd"`
	TapsPresent []string `json:"tapsPresent"`
	// Other are lines mead hands to brew bundle as they are, such as App
	// Store apps and editor extensions, written "kind name".
	Other []string `json:"other"`
	// DifferentCPU is true when the bundle came from the other kind of Mac.
	DifferentCPU bool `json:"differentCpu"`
	// Pins are the pinned packages that will be installed or already are.
	Pins []PinRef `json:"pins"`
	// Services are the services that were running, for packages that will be installed or already are.
	Services []string `json:"services"`
	HasData  bool     `json:"hasData"`
	Merge    Merge    `json:"merge"`
	// InstallBrewfile is the Brewfile to run: the bundle's, without what is skipped.
	InstallBrewfile string `json:"-"`
}

// Summary is what a bundle holds, for someone deciding whether to open it.
// It never carries notes or tags.
type Summary struct {
	Manifest  Manifest `json:"manifest"`
	Formulae  []string `json:"formulae"`
	Casks     []string `json:"casks"`
	Taps      []string `json:"taps"`
	Other     []string `json:"other"`
	Favorites int      `json:"favorites"`
	Tagged    int      `json:"tagged"`
	Notes     int      `json:"notes"`
	Held      int      `json:"held"`
	Pins      int      `json:"pins"`
	Services  int      `json:"services"`
}

func pkgKey(name string, cask bool) string { return store.PkgKey(strings.ToLower(name), cask) }

func entryItem(e brew.BrewfileEntry) Item {
	it := Item{Name: e.Name, Cask: e.Kind == "cask"}
	if parts := strings.Split(e.Name, "/"); len(parts) == 3 {
		if tap := parts[0] + "/" + parts[1]; tap != "homebrew/core" && tap != "homebrew/cask" {
			it.Tap = tap
		}
	}
	return it
}

// Summarize lists what a bundle holds.
func Summarize(b *Bundle) Summary {
	s := Summary{Manifest: b.Manifest, Formulae: []string{}, Casks: []string{}, Taps: []string{}, Other: []string{}}
	for _, e := range brew.ParseBrewfile(b.Brewfile) {
		switch e.Kind {
		case "brew":
			s.Formulae = append(s.Formulae, e.Name)
		case "cask":
			s.Casks = append(s.Casks, e.Name)
		case "tap":
			s.Taps = append(s.Taps, e.Name)
		default:
			s.Other = append(s.Other, e.Kind+" "+e.Name)
		}
	}
	s.Favorites, s.Tagged, s.Notes, s.Held = len(b.Data.Favorites), len(b.Data.Tags), len(b.Data.Notes), len(b.Data.Held)
	s.Pins, s.Services = len(b.Data.Pins), len(b.Data.Services)
	return s
}

// NewPlan works out what importing the bundle would do here.
func NewPlan(b *Bundle, env Env) Plan {
	p := Plan{
		Manifest: b.Manifest, Install: []Item{}, Present: []Item{}, Skipped: []Skipped{}, TapsToAdd: []string{},
		TapsPresent: []string{}, Other: []string{}, Pins: []PinRef{}, Services: []string{}, HasData: b.Manifest.HasData,
		DifferentCPU: b.Manifest.Arch != "" && env.Arch != "" && b.Manifest.Arch != env.Arch,
	}
	entries := brew.ParseBrewfile(b.Brewfile)
	text := b.Brewfile
	bundleTaps := map[string]bool{}
	for _, e := range entries {
		if e.Kind == "tap" {
			bundleTaps[strings.ToLower(e.Name)] = true
		}
	}
	addTap := func(tap string) {
		if tap != "" && !env.Tapped[strings.ToLower(tap)] && !slices.Contains(p.TapsToAdd, tap) {
			p.TapsToAdd = append(p.TapsToAdd, tap)
		}
	}
	text = dropRetiredTaps(text, entries)
	kept := map[string]bool{} // short names that will be here after the install
	for _, e := range entries {
		switch e.Kind {
		case "tap":
			if retiredTaps[strings.ToLower(e.Name)] {
				continue
			}
			if env.Tapped[strings.ToLower(e.Name)] {
				p.TapsPresent = append(p.TapsPresent, e.Name)
			} else {
				addTap(e.Name)
			}
		case "brew", "cask":
			cask := e.Kind == "cask"
			it := entryItem(e)
			short := path.Base(e.Name)
			if env.Installed[pkgKey(e.Name, cask)] || env.Installed[pkgKey(short, cask)] {
				p.Present = append(p.Present, it)
				kept[pkgKey(short, cask)] = true
				continue
			}
			if reason := skipReason(env, it, short); reason != "" {
				p.Skipped = append(p.Skipped, Skipped{Item: it, Reason: reason})
				if out, _, err := brew.RemoveFromBrewfile(text, e.Kind, e.Name); err == nil {
					text = out
				}
				continue
			}
			if it.Tap != "" && !bundleTaps[strings.ToLower(it.Tap)] {
				addTap(it.Tap)
			}
			p.Install = append(p.Install, it)
			kept[pkgKey(short, cask)] = true
		default:
			p.Other = append(p.Other, e.Kind+" "+e.Name)
		}
	}
	sort.Strings(p.TapsToAdd)
	p.InstallBrewfile = text
	if !b.Manifest.HasData {
		return p
	}
	for _, pin := range b.Data.Pins {
		if kept[pkgKey(pin.Name, pin.Cask)] {
			p.Pins = append(p.Pins, pin)
		}
	}
	for _, s := range b.Data.Services {
		if kept[pkgKey(s, false)] {
			p.Services = append(p.Services, s)
		}
	}
	p.Merge = planMerge(b.Data, env)
	return p
}

// retiredTaps are Homebrew's own taps that older Brewfiles still list. Their
// packages moved into homebrew/core and homebrew/cask, and tapping them again
// does nothing useful, so they are neither listed nor run.
var retiredTaps = map[string]bool{
	"homebrew/core": true, "homebrew/cask": true, "homebrew/bundle": true, "homebrew/services": true,
	"homebrew/cask-fonts": true, "homebrew/cask-versions": true, "homebrew/cask-drivers": true,
	"homebrew/command-not-found": true,
}

func dropRetiredTaps(text string, entries []brew.BrewfileEntry) string {
	for _, e := range entries {
		if e.Kind == "tap" && retiredTaps[strings.ToLower(e.Name)] {
			if out, _, err := brew.RemoveFromBrewfile(text, "tap", e.Name); err == nil {
				text = out
			}
		}
	}
	return text
}

// skipReason says why a package that isn't installed can't be installed here.
func skipReason(env Env, it Item, short string) string {
	a, ok := env.Avail[pkgKey(short, it.Cask)]
	if it.Tap != "" {
		// Homebrew can't be asked about a package in a tap that isn't here yet.
		ok = ok && env.Tapped[strings.ToLower(it.Tap)]
	}
	if !ok {
		return ""
	}
	switch {
	case a.Missing:
		return SkipUnavailable
	case a.Disabled:
		return SkipDisabled
	case a.NeedsArch != "" && env.Arch != "" && a.NeedsArch != env.Arch:
		if a.NeedsArch == "x86_64" {
			return SkipIntelOnly
		}
		return SkipArmOnly
	}
	return ""
}

// planMerge counts what Merge would add or change, without changing anything.
func planMerge(d Data, env Env) Merge {
	m := Merge{Settings: []string{}}
	for _, k := range d.Favorites {
		if !env.Mine.Favorites[k] {
			m.Favorites++
		}
	}
	for k, tags := range d.Tags {
		if len(missingTags(env.Mine.Tags[k], tags)) > 0 {
			m.Tags++
		}
	}
	for k, note := range d.Notes {
		switch have := env.Mine.Notes[k]; {
		case have == "":
			m.Notes++
		case have != note:
			m.NotesKept++
		}
	}
	for k, until := range d.Held {
		if store.SnoozeActive(until) && !store.SnoozeActive(env.Mine.Snoozed[k]) {
			m.Held++
		}
	}
	m.Settings = changedSettings(d.Settings, env.Mine.Settings)
	return m
}

func missingTags(have, add []string) []string {
	var out []string
	for _, t := range add {
		if !slices.Contains(have, t) && !slices.Contains(out, t) {
			out = append(out, t)
		}
	}
	return out
}

// Setting names, as the screen shows them.
const (
	SettingAutoUpdatingCasks = "includeAutoUpdatingCasks"
	SettingLatestCasks       = "includeLatestCasks"
	SettingCoolOff           = "coolOffDays"
	SettingDiscover          = "discover"
)

func changedSettings(s Settings, mine store.Settings) []string {
	out := []string{}
	if s.IncludeAutoUpdatingCasks != mine.IncludeAutoUpdatingCasks {
		out = append(out, SettingAutoUpdatingCasks)
	}
	if s.IncludeLatestCasks != mine.IncludeLatestCasks {
		out = append(out, SettingLatestCasks)
	}
	if s.CoolOffDays != mine.CoolOffDays {
		out = append(out, SettingCoolOff)
	}
	if s.DiscoverOff != mine.DiscoverOff {
		out = append(out, SettingDiscover)
	}
	return out
}

// Apply merges the bundle's data into this Mac's. It adds favorites, tags
// and held updates that aren't here, fills in notes that are empty and keeps
// the ones already written, and sets the portable settings. Nothing is
// removed. It's meant to be called from inside Store.Update.
func Apply(d Data, mine *store.UserData) {
	for _, k := range d.Favorites {
		mine.Favorites[k] = true
	}
	for k, tags := range d.Tags {
		if add := missingTags(mine.Tags[k], tags); len(add) > 0 {
			mine.Tags[k] = append(slices.Clone(mine.Tags[k]), add...)
		}
	}
	for k, note := range d.Notes {
		if mine.Notes[k] == "" && note != "" {
			mine.Notes[k] = note
		}
	}
	for k, until := range d.Held {
		if store.SnoozeActive(until) && !store.SnoozeActive(mine.Snoozed[k]) {
			mine.Snoozed[k] = until
		}
	}
	mine.Settings.IncludeAutoUpdatingCasks = d.Settings.IncludeAutoUpdatingCasks
	mine.Settings.IncludeLatestCasks = d.Settings.IncludeLatestCasks
	mine.Settings.CoolOffDays = d.Settings.CoolOffDays
	mine.Settings.DiscoverOff = d.Settings.DiscoverOff
}

// DataFrom reads the part of mead's data a bundle carries: not the history,
// not what mead has seen on this Mac, and only the portable settings.
// Snoozes that have ended are left out. pins and services come from Homebrew,
// not from the store.
func DataFrom(u store.UserData, pins []PinRef, services []string) Data {
	d := Data{Favorites: []string{}, Tags: map[string][]string{}, Notes: map[string]string{}, Held: map[string]string{}, Pins: pins, Services: services}
	for k, on := range u.Favorites {
		if on {
			d.Favorites = append(d.Favorites, k)
		}
	}
	sort.Strings(d.Favorites)
	for k, tags := range u.Tags {
		d.Tags[k] = slices.Clone(tags)
	}
	for k, note := range u.Notes {
		d.Notes[k] = note
	}
	for k, until := range u.Snoozed {
		if store.SnoozeActive(until) {
			d.Held[k] = until
		}
	}
	d.Settings = Settings{
		IncludeAutoUpdatingCasks: u.Settings.IncludeAutoUpdatingCasks,
		IncludeLatestCasks:       u.Settings.IncludeLatestCasks,
		CoolOffDays:              u.Settings.CoolOffDays,
		DiscoverOff:              u.Settings.DiscoverOff,
	}
	return d.normal()
}

// ThisArch names the CPU this build runs on the way a bundle does.
func ThisArch(goarch string) string {
	if goarch == "amd64" {
		return "x86_64"
	}
	return goarch
}
