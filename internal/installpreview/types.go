// Package installpreview works out what installing a formula or cask would
// do before it does anything: which packages come along, how much each
// downloads and takes on disk, whether it builds from source, who it comes
// from and whether Homebrew trusts them, whether the bottle carries a build
// attestation, whether it needs an administrator's password and whether it
// has known vulnerabilities.
//
// It never guesses. Anything it can't find out is reported as unknown with
// the reason, so the person and an assistant can say so plainly.
package installpreview

import (
	"fmt"
	"strings"
)

// Target is one package to look at.
type Target struct {
	Name   string `json:"name"`
	IsCask bool   `json:"isCask"`
}

// Bytes is a size, or the reason it isn't known.
type Bytes struct {
	Known bool  `json:"known"`
	Bytes int64 `json:"bytes"`
	// Human is Bytes as a person reads it, such as "324.7 KB".
	Human string `json:"human,omitempty"`
	// Source says where a known size comes from.
	Source string `json:"source,omitempty"`
	// Reason says why an unknown size isn't known.
	Reason string `json:"reason,omitempty"`
}

// Sources of a size.
const (
	SourceManifest = "Homebrew's bottle manifest"
	SourceBottle   = "the bottle's download header"
	SourceBrew     = "brew"
	SourceCask     = "the download's header"
)

func known(n int64, source string) Bytes {
	return Bytes{Known: true, Bytes: n, Human: HumanBytes(n), Source: source}
}

func unknown(reason string) Bytes { return Bytes{Reason: reason} }

// HumanBytes writes a size in the units Homebrew and the Finder use.
func HumanBytes(n int64) string {
	units := []string{"B", "KB", "MB", "GB", "TB"}
	f := float64(n)
	i := 0
	for f >= 999.95 && i < len(units)-1 {
		f /= 1000
		i++
	}
	if i == 0 {
		return fmt.Sprintf("%d B", n)
	}
	return strings.TrimSuffix(fmt.Sprintf("%.1f", f), ".0") + " " + units[i]
}

// Trust states of a tap.
const (
	TrustOfficial  = "official"
	TrustTrusted   = "trusted"
	TrustUntrusted = "untrusted"
	TrustUnknown   = "unknown"
)

// Trust is whether Homebrew will load packages from the tap a package is in.
type Trust struct {
	State  string `json:"state"`
	Reason string `json:"reason,omitempty"`
}

// Attestation states of a bottle.
const (
	// AttestationPublished means Homebrew published a signed build
	// attestation with the bottle. mead hasn't checked its signature:
	// Homebrew does when it installs, if it's set to.
	AttestationPublished = "published"
	// AttestationNone means the bottle's manifest carries no attestation.
	AttestationNone = "none"
	// AttestationUnknown means it couldn't be looked up, or doesn't apply.
	AttestationUnknown = "unknown"
)

// Attestation is whether a bottle comes with a signed build record.
type Attestation struct {
	State  string `json:"state"`
	Reason string `json:"reason,omitempty"`
}

// Build says how a package gets onto the Mac.
const (
	BuildBottle   = "bottle"
	BuildSource   = "source"
	BuildDownload = "download"
	BuildUnknown  = "unknown"
)

// Vulnerability states.
const (
	VulnsChecked = "checked"
	VulnsUnknown = "unknown"
	// VulnsPending means the check hasn't run yet.
	VulnsPending = "pending"
)

// Vulns is what OSV.dev knows about a formula, through `brew vulns`.
type Vulns struct {
	State string `json:"state"`
	// Open are unresolved advisories, Patched the ones the formula's own
	// patches resolve.
	Open    int `json:"open"`
	Patched int `json:"patched"`
	// Highest is the worst severity among the open ones.
	Highest string `json:"highest,omitempty"`
	// IDs are the open advisories, up to five.
	IDs    []string `json:"ids,omitempty"`
	Reason string   `json:"reason,omitempty"`
}

// Item is one package an install would add.
type Item struct {
	Name     string `json:"name"`
	FullName string `json:"fullName,omitempty"`
	IsCask   bool   `json:"isCask"`
	Version  string `json:"version,omitempty"`
	// Requested is true for what was asked for, false for what comes along.
	Requested bool   `json:"requested"`
	Tap       string `json:"tap,omitempty"`
	Trust     Trust  `json:"trust"`
	// Build is one of the Build constants, BuildReason why when it's
	// source or unknown.
	Build       string `json:"build"`
	BuildReason string `json:"buildReason,omitempty"`
	Download    Bytes  `json:"download"`
	// Disk is the space it takes once installed.
	Disk        Bytes       `json:"disk"`
	Attestation Attestation `json:"attestation"`
	// NeedsAdmin is true when installing asks for an administrator's
	// password: a cask with a macOS installer package. AdminReason is
	// "pkg" or "installer script".
	NeedsAdmin  bool   `json:"needsAdmin"`
	AdminReason string `json:"adminReason,omitempty"`
	Vulns       Vulns  `json:"vulns"`
	// AlreadyInstalled is true for something that was asked for and is
	// here already, so it adds nothing.
	AlreadyInstalled bool `json:"alreadyInstalled,omitempty"`
	Deprecated       bool `json:"deprecated,omitempty"`
	Disabled         bool `json:"disabled,omitempty"`
	// HasHead is true for a formula that defines a HEAD version, which
	// brew install --HEAD builds from the project's repository.
	HasHead bool `json:"hasHead,omitempty"`
	// Error is set when mead couldn't read this package at all.
	Error string `json:"error,omitempty"`
}

// Total adds up the sizes that are known.
type Total struct {
	Bytes int64  `json:"bytes"`
	Human string `json:"human,omitempty"`
	// Known and Unknown count the packages with and without a size, so a
	// partial total is never read as the whole.
	Known   int `json:"known"`
	Unknown int `json:"unknown"`
}

// Preview is what installing the targets would do.
type Preview struct {
	// Items are what was asked for first, then what comes along.
	Items    []Item `json:"items"`
	Download Total  `json:"download"`
	OnDisk   Total  `json:"onDisk"`
	// PlanReason is set when brew couldn't say which dependencies are
	// missing, so only what was asked for is listed.
	PlanReason string `json:"planReason,omitempty"`
	// LookupsOff is true when the user turned off mead's own size lookups
	// in Settings. Sizes then only come from brew.
	LookupsOff bool `json:"lookupsOff,omitempty"`
}

func total(items []Item, pick func(Item) Bytes) Total {
	var t Total
	for _, it := range items {
		if it.AlreadyInstalled {
			continue
		}
		if b := pick(it); b.Known {
			t.Bytes += b.Bytes
			t.Known++
		} else {
			t.Unknown++
		}
	}
	if t.Known > 0 {
		t.Human = HumanBytes(t.Bytes)
	}
	return t
}
