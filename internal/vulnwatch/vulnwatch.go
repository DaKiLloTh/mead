// Package vulnwatch checks, on a schedule, whether an advisory published since
// the last check affects an installed formula, so mead can tell the user. It
// only reports. It never upgrades anything (see #54).
//
// The check is the same `brew vulns` scan the Security page runs, which asks
// OSV.dev about the installed versions. Each advisory is reported once: mead
// keeps the ones it has seen, and the first check after the user turns the
// watch on only notes what is already there.
package vulnwatch

import (
	"context"
	"slices"
	"strings"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
)

// Finding is a package with advisories that weren't there at the last check.
type Finding struct {
	Name string
	// Severity is the highest of the new advisories.
	Severity security.VulnSeverity
	// IDs are the new advisories, most severe first.
	IDs []string
}

// Watcher runs the check. Its parts are fields so tests can replace them.
type Watcher struct {
	// Settings says whether the watch is on, how often to check, in hours, and
	// when it last did.
	Settings  func() (on bool, hours int, last time.Time)
	Installed func(context.Context) ([]brew.BrewPackage, error)
	Scan      func(context.Context, []brew.BrewPackage) ([]security.VulnResult, error)
	// Note files the open advisories as "<package>|<ID>" and returns the new
	// ones (store.NoteAdvisories).
	Note func(current []string, now time.Time) ([]string, error)
	// Checked records that a check finished.
	Checked func(time.Time) error
	// Away is true when the user isn't looking at mead, so a notification would
	// be seen. The check waits until then.
	Away func() bool
	Now  func() time.Time
}

// Due reports whether a check should run now: the watch is on, the user is
// away, and the interval has passed since the last one.
func (w *Watcher) Due() bool {
	on, hours, last := w.Settings()
	if !on || !w.Away() {
		return false
	}
	return last.IsZero() || w.Now().Sub(last) >= time.Duration(hours)*time.Hour
}

// Check runs the check if it's due. ran is false when it wasn't, or when the
// scan couldn't give an answer, which leaves it due so it's tried again.
func (w *Watcher) Check(ctx context.Context) (found []Finding, ran bool, err error) {
	if !w.Due() {
		return nil, false, nil
	}
	pkgs, err := w.Installed(ctx)
	if err != nil {
		return nil, false, err
	}
	results, err := w.Scan(ctx, pkgs)
	if err != nil {
		return nil, false, err
	}
	// A scan that couldn't check anything says nothing about what's open, so
	// it mustn't forget what was seen.
	checked := 0
	for _, r := range results {
		if r.Error == "" && !r.Skipped {
			checked++
		}
	}
	if len(results) > 0 && checked == 0 {
		return nil, false, nil
	}
	now := w.Now()
	byKey := map[string]security.Vulnerability{}
	var current []string
	for _, r := range results {
		if r.Error != "" || r.Skipped {
			continue
		}
		for _, v := range r.Open {
			key := Key(r.Name, v.ID)
			byKey[key] = v
			current = append(current, key)
		}
	}
	fresh, err := w.Note(current, now)
	if err != nil {
		return nil, false, err
	}
	if err := w.Checked(now); err != nil {
		return nil, true, err
	}
	return group(fresh, byKey), true, nil
}

// Key is how an advisory on a package is filed.
func Key(pkg, id string) string { return pkg + "|" + id }

func group(fresh []string, byKey map[string]security.Vulnerability) []Finding {
	byName := map[string]*Finding{}
	var names []string
	for _, key := range fresh {
		name, _, _ := strings.Cut(key, "|")
		v := byKey[key]
		f := byName[name]
		if f == nil {
			f = &Finding{Name: name, Severity: security.VulnSeverityUnknown}
			byName[name] = f
			names = append(names, name)
		}
		if rank(v.Severity) > rank(f.Severity) {
			f.Severity = v.Severity
		}
		f.IDs = append(f.IDs, v.ID)
	}
	out := make([]Finding, 0, len(names))
	for _, name := range names {
		out = append(out, *byName[name])
	}
	slices.SortStableFunc(out, func(a, b Finding) int {
		if d := rank(b.Severity) - rank(a.Severity); d != 0 {
			return d
		}
		return strings.Compare(a.Name, b.Name)
	})
	return out
}

func rank(s security.VulnSeverity) int {
	switch s {
	case security.VulnSeverityCritical:
		return 4
	case security.VulnSeverityHigh:
		return 3
	case security.VulnSeverityMedium:
		return 2
	case security.VulnSeverityLow:
		return 1
	}
	return 0
}
