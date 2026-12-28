package brew

import (
	"context"
	"encoding/json/v2"
	"fmt"
	"sort"
	"strings"

	"mead/internal/platform"
)

// What Homebrew says about Intel Macs and older versions of macOS, checked in
// December 2026 against:
//   - https://brew.sh/2026/09/13/homebrew-7.0.0/ : Intel moved to Tier 3 in
//     September 2026, with no new bottles. Homebrew "still runs on Intel until
//     September 2027", and the table dates removal as 2027-09-01.
//   - https://docs.brew.sh/Support-Tiers : Tier 1 is Apple Silicon on the three
//     newest macOS versions (Golden Gate 27, Tahoe 26, Sequoia 15 as of
//     September 2026). Big Sur 11 to Sonoma 14 are Tier 3. In or after
//     September 2027 Tier 1 is expected to be macOS 28, 27 and 26 and Big Sur
//     becomes unsupported.
const (
	// OutlookIntel is an Intel Mac: Tier 3, and Homebrew stops running on it.
	OutlookIntel = "intel"
	// OutlookTier3 is Apple Silicon on a macOS that Homebrew no longer tests.
	OutlookTier3 = "tier3"
	// OutlookUnsupported is a macOS Homebrew has said it will drop.
	OutlookUnsupported = "unsupported"
	// OutlookApproaching is Apple Silicon on macOS 15, which is Tier 1 now and
	// expected to fall to Tier 3 in or after September 2027.
	OutlookApproaching = "approaching"
	// OutlookOK needs no warning.
	OutlookOK = "ok"

	// IntelEndDate is when Homebrew stops running on Intel Macs.
	IntelEndDate = "2027-09-01"
	// TierShiftDate is the month Homebrew's support tiers are expected to move on.
	TierShiftDate = "2027-09"
)

// Source URLs for the claims above.
const (
	Homebrew7Post     = "https://brew.sh/2026/09/13/homebrew-7.0.0/"
	SupportTiersPage  = "https://docs.brew.sh/Support-Tiers"
	maxOutlookListing = 500
)

// OutlookPackage is an installed formula and what its bottles mean for this Mac.
type OutlookPackage struct {
	Name    string `json:"name"`
	Version string `json:"version"`
}

// OutlookEvent is something that changes on a date.
type OutlookEvent struct {
	// Kind is "intelStops" (Homebrew stops running on Intel Macs) or
	// "tierShift" (Tier 1 moves on, so macOS 15 becomes Tier 3).
	Kind string `json:"kind"`
	// Date is YYYY-MM-DD, or YYYY-MM when Homebrew only names the month.
	Date string `json:"date"`
}

// Outlook is what Homebrew's support plans mean for this Mac's packages.
type Outlook struct {
	Arch      string `json:"arch"`
	MacOS     string `json:"macos"`
	MacOSName string `json:"macosName"`
	// BottleTag is the tag of the bottles made for this Mac, such as arm64_sonoma.
	BottleTag string `json:"bottleTag"`
	// Status is one of the Outlook constants.
	Status string `json:"status"`
	// Relevant is false when this Mac needs no warning. The lists are then empty
	// and brew wasn't asked about packages.
	Relevant bool           `json:"relevant"`
	Events   []OutlookEvent `json:"events"`
	// Checked is how many installed formulae were looked at.
	Checked int `json:"checked"`
	// BuiltFromSource are installed formulae that were built on this Mac.
	BuiltFromSource []OutlookPackage `json:"builtFromSource"`
	// NoBottle have no bottle for this Mac today, so installing or upgrading
	// builds them from source.
	NoBottle []OutlookPackage `json:"noBottle"`
	// AtRisk have a bottle for this Mac today but, on a Tier 3 Mac, new versions
	// may not get one.
	AtRisk []OutlookPackage `json:"atRisk"`
	// Truncated is true when a list was cut short.
	Truncated bool `json:"truncated,omitempty"`
}

// Bottle is one bottle in a formula's JSON.
type Bottle struct {
	Tag    string
	Cellar string
}

// FormulaBottles is an installed formula with the bottles the current formula
// has.
type FormulaBottles struct {
	Name    string
	Version string
	// Bottles are empty when the formula has none.
	Bottles []Bottle
	// PouredFromBottle is false when this Mac built it from source.
	PouredFromBottle bool
}

// macOSNames maps a macOS major version to the name Homebrew uses in bottle tags.
var macOSNames = map[int]string{
	11: "big_sur", 12: "monterey", 13: "ventura", 14: "sonoma",
	15: "sequoia", 26: "tahoe", 27: "golden_gate",
}

// macOSTitles are the names people use.
var macOSTitles = map[int]string{
	11: "Big Sur", 12: "Monterey", 13: "Ventura", 14: "Sonoma",
	15: "Sequoia", 26: "Tahoe", 27: "Golden Gate",
}

// BottleTag is the tag Homebrew gives bottles for this Mac, such as
// arm64_sonoma or sequoia (Intel has no prefix). It is empty for a macOS
// version this list doesn't know.
func BottleTag(m platform.Mac) string {
	name := macOSNames[m.Major]
	if name == "" {
		return ""
	}
	if m.Arch == "arm64" {
		return "arm64_" + name
	}
	return name
}

// tagMajor is the macOS version a bottle tag is for, or 0 for a tag that
// isn't a macOS one on this architecture (all, another architecture, Linux).
func tagMajor(tag, arch string) int {
	name := tag
	if arch == "arm64" {
		var ok bool
		if name, ok = strings.CutPrefix(tag, "arm64_"); !ok {
			return 0
		}
	}
	for major, n := range macOSNames {
		if n == name {
			return major
		}
	}
	return 0
}

// usable reports whether Homebrew would pour one of the bottles on this Mac.
// It takes the bottle for this exact system or, as Homebrew does, one built on
// an older macOS when it doesn't depend on where it is installed or on the
// system (a relocatable cellar). A bottle tagged "all" works anywhere.
func usable(m platform.Mac, bottles []Bottle) bool {
	for _, b := range bottles {
		if b.Tag == "all" {
			return true
		}
		major := tagMajor(b.Tag, m.Arch)
		if major == 0 {
			continue
		}
		if major == m.Major {
			return true
		}
		if major < m.Major && (b.Cellar == ":any" || b.Cellar == ":any_skip_relocation") {
			return true
		}
	}
	return false
}

// OutlookFor works out the status of a Mac and what happens on which date,
// without looking at packages.
func OutlookFor(m platform.Mac) *Outlook {
	o := &Outlook{
		Arch: m.Arch, MacOS: m.Version, MacOSName: macOSTitles[m.Major], BottleTag: BottleTag(m), Status: OutlookOK,
		Events: []OutlookEvent{}, BuiltFromSource: []OutlookPackage{}, NoBottle: []OutlookPackage{}, AtRisk: []OutlookPackage{},
	}
	switch {
	case m.Arch == "x86_64":
		o.Status = OutlookIntel
		o.Events = append(o.Events, OutlookEvent{Kind: "intelStops", Date: IntelEndDate})
	case m.Major == 0:
		// An unknown version gives nothing to base a warning on.
	case m.Major <= 11:
		o.Status = OutlookUnsupported
		o.Events = append(o.Events, OutlookEvent{Kind: "tierShift", Date: TierShiftDate})
	case m.Major <= 14:
		o.Status = OutlookTier3
		o.Events = append(o.Events, OutlookEvent{Kind: "tierShift", Date: TierShiftDate})
	case m.Major == 15:
		o.Status = OutlookApproaching
		o.Events = append(o.Events, OutlookEvent{Kind: "tierShift", Date: TierShiftDate})
	}
	o.Relevant = o.Status != OutlookOK
	return o
}

// ComputeOutlook sorts installed formulae by what their bottles mean for this
// Mac. A formula can be in more than one list: built from source and without a
// bottle, say.
func ComputeOutlook(m platform.Mac, formulae []FormulaBottles) *Outlook {
	o := OutlookFor(m)
	if !o.Relevant {
		return o
	}
	tier3 := o.Status != OutlookApproaching
	o.Checked = len(formulae)
	sorted := append([]FormulaBottles(nil), formulae...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].Name < sorted[j].Name })
	for _, f := range sorted {
		p := OutlookPackage{Name: f.Name, Version: f.Version}
		built := !f.PouredFromBottle
		has := usable(m, f.Bottles)
		if built {
			o.BuiltFromSource = append(o.BuiltFromSource, p)
		}
		switch {
		case !has:
			o.NoBottle = append(o.NoBottle, p)
		case tier3 && !built:
			o.AtRisk = append(o.AtRisk, p)
		}
	}
	for _, list := range []*[]OutlookPackage{&o.BuiltFromSource, &o.NoBottle, &o.AtRisk} {
		if len(*list) > maxOutlookListing {
			*list = (*list)[:maxOutlookListing]
			o.Truncated = true
		}
	}
	return o
}

// decodeOutlookFormulae reads the bottles and install method of each formula
// from `brew info --json=v2 --installed --formula`.
func decodeOutlookFormulae(data []byte) ([]FormulaBottles, error) {
	var raw struct {
		Formulae []struct {
			Name   string `json:"name"`
			Bottle struct {
				Stable struct {
					Files map[string]struct {
						Cellar string `json:"cellar"`
					} `json:"files"`
				} `json:"stable"`
			} `json:"bottle"`
			Installed []struct {
				Version          string `json:"version"`
				PouredFromBottle *bool  `json:"poured_from_bottle"`
			} `json:"installed"`
		} `json:"formulae"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, fmt.Errorf("parsing brew info output: %w", err)
	}
	out := []FormulaBottles{}
	for _, f := range raw.Formulae {
		if len(f.Installed) == 0 {
			continue
		}
		last := f.Installed[len(f.Installed)-1]
		// A keg that doesn't say how it was installed is taken to be a bottle.
		fb := FormulaBottles{Name: f.Name, Version: last.Version, PouredFromBottle: last.PouredFromBottle == nil || *last.PouredFromBottle}
		for tag, file := range f.Bottle.Stable.Files {
			fb.Bottles = append(fb.Bottles, Bottle{Tag: tag, Cellar: file.Cellar})
		}
		out = append(out, fb)
	}
	return out, nil
}

// LoadOutlook is the outlook for a Mac. It only asks brew about packages when
// the Mac needs a warning.
func LoadOutlook(ctx context.Context, m platform.Mac) (*Outlook, error) {
	if o := OutlookFor(m); !o.Relevant {
		return o, nil
	}
	out, err := RunBrew(ctx, "info", "--json=v2", "--installed", "--formula")
	if err != nil {
		return nil, err
	}
	formulae, err := decodeOutlookFormulae([]byte(out))
	if err != nil {
		return nil, err
	}
	return ComputeOutlook(m, formulae), nil
}
