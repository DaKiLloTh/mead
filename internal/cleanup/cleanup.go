// Package cleanup suggests packages to remove, from evidence of what the user
// actually uses: when a program's file was last read, when an app was last
// opened (from Spotlight), and whether anything still needs the package.
//
// It only looks. It never removes anything: the user picks from the
// suggestions in mead and removes them through the normal uninstall approval.
//
// The evidence has limits, and every suggestion says which it rests on. macOS
// updates a file's access time at most about once a day, and only when
// something reads the file, so "last used" is a day or so out of date. Backups
// and virus scanners read files too, which makes a program look used when it
// isn't: that errs on the side of keeping a package, never of suggesting one
// that is in use.
package cleanup

import (
	"fmt"
	"sort"
	"time"
)

// Why a package is suggested. The frontend writes the sentence from these.
const (
	// ReasonOrphan is a formula installed only for something that has since
	// been removed, which `brew autoremove` would remove.
	ReasonOrphan = "orphan"
	// ReasonNeverUsed is a program that hasn't been run since it was installed.
	ReasonNeverUsed = "neverUsed"
	// ReasonUnused is a program last run a long time ago.
	ReasonUnused = "unused"
	// ReasonNeverOpened is an app that hasn't been opened since it was installed.
	ReasonNeverOpened = "neverOpened"
	// ReasonNotOpened is an app last opened a long time ago.
	ReasonNotOpened = "notOpened"
)

// Where a last-used time came from.
const (
	SourceBinary    = "binary"    // access time of a program in bin or sbin
	SourceSpotlight = "spotlight" // kMDItemLastUsedDate, which Spotlight keeps for apps
	SourceApp       = "app"       // access time of an app's executable
)

// Why something that would be suggested is left out.
const (
	ExcludedPinned   = "pinned"
	ExcludedNeeded   = "needed"
	ExcludedBrewfile = "brewfile"
	ExcludedFavorite = "favorite"
	ExcludedService  = "service"
)

const (
	day = 24 * time.Hour
	// GraceAfterInstall is how long after installing something it can't be
	// called never used: the user may not have got round to it yet.
	GraceAfterInstall = 30 * day
	// UnusedAfter is how long since a program last ran before it's suggested.
	UnusedAfter = 180 * day
	// NotOpenedAfter is how long since an app was last opened before it's suggested.
	NotOpenedAfter = 365 * day
	// installSlack is how long after the install time a file can still have been
	// read by the install itself (relinking, codesigning, checks), so that
	// reading it isn't counted as using it.
	installSlack = day
)

// Candidate is one installed package and what is known about it.
type Candidate struct {
	Name   string
	IsCask bool
	Desc   string
	// InstalledAt is a Unix time, or 0 if unknown.
	InstalledAt int64
	// AsDependency is a formula installed only because another needed it.
	AsDependency bool
	OnRequest    bool
	// NeededBy is the installed packages that depend on it.
	NeededBy []string
	// HasEvidence is true when there is something to tell use from non-use: a
	// formula with programs, or a cask with an app.
	HasEvidence bool
	// LastUsed is the latest sign of use, or zero if none.
	LastUsed       time.Time
	LastUsedSource string

	Pinned, InBrewfile, Favorite, HasService bool
}

// Suggestion is a package it makes sense to remove, and the evidence.
type Suggestion struct {
	Name   string `json:"name"`
	IsCask bool   `json:"isCask"`
	Desc   string `json:"desc"`
	Reason string `json:"reason"`
	// Why is the reason in a sentence, for assistants.
	Why string `json:"why"`
	// InstalledAt and LastUsedAt are Unix times, 0 when unknown.
	InstalledAt int64 `json:"installedAt"`
	LastUsedAt  int64 `json:"lastUsedAt"`
	// LastUsedSource is one of the Source constants, or "".
	LastUsedSource string `json:"lastUsedSource"`
	// Leaf is a formula nothing installed depends on.
	Leaf      bool   `json:"leaf"`
	SizeBytes int64  `json:"sizeBytes"`
	SizeHuman string `json:"sizeHuman"`
}

// Exclusion is a package that would be suggested but is left alone.
type Exclusion struct {
	Name   string `json:"name"`
	IsCask bool   `json:"isCask"`
	// Reason is one of the Excluded constants.
	Reason string `json:"reason"`
	// By names what needs it, for ExcludedNeeded.
	By []string `json:"by"`
}

// Report is everything the Maintenance view and assistants show.
type Report struct {
	Suggestions []Suggestion `json:"suggestions"`
	TotalBytes  int64        `json:"totalBytes"`
	TotalHuman  string       `json:"totalHuman"`
	Excluded    []Exclusion  `json:"excluded"`
	// Checked is how many installed packages were looked at.
	Checked int `json:"checked"`
	// NoEvidence is how many had nothing to tell use from non-use, such as
	// libraries, so they can only be suggested when nothing needs them.
	NoEvidence int `json:"noEvidence"`
	// Spotlight is false when macOS gave no last-opened dates for any app, so
	// apps were judged only by their access time.
	Spotlight   bool  `json:"spotlight"`
	GeneratedAt int64 `json:"generatedAt"`
}

// evaluate says whether a package would be suggested, and why.
func evaluate(c Candidate, now time.Time) (reason, why string, ok bool) {
	installed := time.Time{}
	if c.InstalledAt > 0 {
		installed = time.Unix(c.InstalledAt, 0)
	}
	sinceInstall := now.Sub(installed)
	if c.InstalledAt <= 0 {
		sinceInstall = 0
	}

	if !c.IsCask && c.AsDependency && !c.OnRequest && len(c.NeededBy) == 0 {
		return ReasonOrphan, "installed only for something that was removed since, and nothing needs it now", true
	}
	// Something only there for another package isn't judged by use: it runs
	// when that package does. One the user asked for is, and is left alone
	// if something needs it (see exclusion).
	if !c.HasEvidence || (!c.IsCask && len(c.NeededBy) > 0 && !c.OnRequest) {
		return "", "", false
	}
	never := c.LastUsed.IsZero() || (!installed.IsZero() && c.LastUsed.Before(installed.Add(installSlack)))
	idle := now.Sub(c.LastUsed)
	switch {
	case never && sinceInstall >= GraceAfterInstall && c.IsCask:
		return ReasonNeverOpened, fmt.Sprintf("never opened in the %d days since it was installed", days(sinceInstall)), true
	case never && sinceInstall >= GraceAfterInstall:
		return ReasonNeverUsed, fmt.Sprintf("none of its programs have run in the %d days since it was installed", days(sinceInstall)), true
	case never:
		return "", "", false
	case c.IsCask && idle >= NotOpenedAfter:
		return ReasonNotOpened, fmt.Sprintf("last opened %d days ago", days(idle)), true
	case !c.IsCask && idle >= UnusedAfter:
		return ReasonUnused, fmt.Sprintf("its programs last ran %d days ago", days(idle)), true
	}
	return "", "", false
}

func days(d time.Duration) int { return int(d / day) }

// exclusion says why a package that would be suggested must be left alone.
func exclusion(c Candidate) (string, bool) {
	switch {
	case c.Pinned:
		return ExcludedPinned, true
	case len(c.NeededBy) > 0:
		return ExcludedNeeded, true
	case c.InBrewfile:
		return ExcludedBrewfile, true
	case c.Favorite:
		return ExcludedFavorite, true
	case c.HasService:
		return ExcludedService, true
	}
	return "", false
}

// Suggest picks the packages to suggest from what's known about each. size
// measures a package, and is only called for the ones suggested, because
// measuring every package on a big Mac is slow. The result is largest first.
func Suggest(cands []Candidate, now time.Time, size func(Candidate) int64, human func(int64) string) ([]Suggestion, []Exclusion) {
	suggestions := []Suggestion{}
	excluded := []Exclusion{}
	for _, c := range cands {
		reason, why, ok := evaluate(c, now)
		if !ok {
			continue
		}
		if r, skip := exclusion(c); skip {
			excluded = append(excluded, Exclusion{Name: c.Name, IsCask: c.IsCask, Reason: r, By: append([]string{}, c.NeededBy...)})
			continue
		}
		s := Suggestion{
			Name: c.Name, IsCask: c.IsCask, Desc: c.Desc, Reason: reason, Why: why,
			InstalledAt: c.InstalledAt, LastUsedSource: c.LastUsedSource,
			Leaf: !c.IsCask,
		}
		if !c.LastUsed.IsZero() {
			s.LastUsedAt = c.LastUsed.Unix()
		}
		s.SizeBytes = size(c)
		s.SizeHuman = human(s.SizeBytes)
		suggestions = append(suggestions, s)
	}
	sort.SliceStable(suggestions, func(i, j int) bool { return suggestions[i].SizeBytes > suggestions[j].SizeBytes })
	sort.SliceStable(excluded, func(i, j int) bool { return excluded[i].Name < excluded[j].Name })
	return suggestions, excluded
}
