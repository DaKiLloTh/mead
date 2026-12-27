// Package cooloff holds new versions back for a few days before mead suggests
// them, so a broken or tampered release has time to be noticed. It never
// upgrades anything: a held update stays on the list and can be upgraded by
// hand.
//
// Homebrew doesn't say when a version came out, so the clock starts when mead
// first sees the version in `brew outdated`. That can be later than the real
// release, which only makes the wait a little longer.
package cooloff

import (
	"context"
	"slices"
	"strings"
	"sync"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
	"mead/internal/store"
)

// Choices are the waits Settings offers, in days. Zero is off.
var Choices = []int{0, 1, 3, 7, 14}

// Valid reports whether days is a wait Settings can save.
func Valid(days int) bool { return slices.Contains(Choices, days) }

// DaysLeft is how many days a version first seen at firstSeen is still held
// for, counting a part day as a whole one. It's 0 when the wait is over or off.
func DaysLeft(firstSeen, now time.Time, days int) int {
	if days <= 0 {
		return 0
	}
	left := firstSeen.Add(time.Duration(days) * 24 * time.Hour).Sub(now)
	if left <= 0 {
		return 0
	}
	whole := int(left / (24 * time.Hour))
	if left%(24*time.Hour) > 0 {
		whole++
	}
	return whole
}

// Key is how a package's first-seen record is filed.
func Key(p brew.OutdatedPackage) string { return store.PkgKey(p.Name, p.IsCask) }

// Seen is when mead first saw a version.
type Seen func(key, version string) (time.Time, bool)

// Vulnerable names the formulae among names whose installed version has open
// vulnerabilities, which a newer version is taken to fix.
type Vulnerable func(ctx context.Context, pkgs []brew.OutdatedPackage) (map[string]bool, error)

// Apply sets HeldDays on each package that's still waiting out the wait.
// Packages the clock hasn't started for count as first seen now. A package
// with open vulnerabilities in the version installed isn't held. If that can't
// be checked, it stays held.
func Apply(ctx context.Context, pkgs []brew.OutdatedPackage, days int, now time.Time, seen Seen, vulnerable Vulnerable) []brew.OutdatedPackage {
	out := slices.Clone(pkgs)
	if days <= 0 {
		return out
	}
	var held []brew.OutdatedPackage
	for i, p := range out {
		first, ok := seen(Key(p), p.CurrentVersion)
		if !ok {
			first = now
		}
		out[i].HeldDays = DaysLeft(first, now, days)
		if out[i].HeldDays > 0 && !p.IsCask {
			held = append(held, p)
		}
	}
	if len(held) == 0 || vulnerable == nil {
		return out
	}
	fixes, err := vulnerable(ctx, held)
	if err != nil {
		return out
	}
	for i, p := range out {
		if out[i].HeldDays > 0 && !out[i].IsCask && fixes[p.Name] {
			out[i].HeldDays = 0
			out[i].SecurityFix = true
		}
	}
	return out
}

// Record notes the versions on a list of what's outdated, starting
// the clock for any that are new.
func Record(s *store.Store, pkgs []brew.OutdatedPackage, now time.Time) {
	seen := make([]store.SeenVersion, 0, len(pkgs))
	for _, p := range pkgs {
		seen = append(seen, store.SeenVersion{Key: Key(p), Version: p.CurrentVersion})
	}
	_ = s.NoteVersions(seen, now)
}

// Holder applies the wait using mead's own data, checking for vulnerabilities
// only for what's held and remembering the answers for a while.
type Holder struct {
	Settings func() int
	Seen     Seen
	// Scan checks installed formulae for open vulnerabilities.
	Scan func(ctx context.Context, pkgs []brew.BrewPackage) ([]security.VulnResult, error)
	Now  func() time.Time

	mu    sync.Mutex
	known map[string]known
}

type known struct {
	vulnerable bool
	// failed is true when the check couldn't answer, so there's no answer to reuse.
	failed bool
	at     time.Time
}

// vulnTTL is how long a vulnerability answer is reused.
const vulnTTL = time.Hour

// failedTTL is how long mead waits before asking again about a package that
// couldn't be checked, so a missing `brew vulns`, a tap formula it can't look
// up or no network doesn't mean a scan on every refresh.
const failedTTL = 30 * time.Minute

// Apply is Apply with this holder's settings and checks.
func (h *Holder) Apply(ctx context.Context, pkgs []brew.OutdatedPackage) []brew.OutdatedPackage {
	return Apply(ctx, pkgs, h.Settings(), h.Now(), h.Seen, h.vulnerable)
}

func (h *Holder) vulnerable(ctx context.Context, pkgs []brew.OutdatedPackage) (map[string]bool, error) {
	now := h.Now()
	found := map[string]bool{}
	var ask []brew.BrewPackage
	h.mu.Lock()
	if h.known == nil {
		h.known = map[string]known{}
	}
	for _, p := range pkgs {
		installed := lastVersion(p)
		if k, ok := h.known[p.Name+"@"+installed]; ok {
			if k.failed && now.Sub(k.at) < failedTTL {
				continue // couldn't be checked a moment ago
			}
			if !k.failed && now.Sub(k.at) < vulnTTL {
				found[p.Name] = k.vulnerable
				continue
			}
		}
		// The outdated list names a tap's formula in full, as brew vulns does.
		ask = append(ask, brew.BrewPackage{Name: p.Name, FullName: p.Name, Installed: true, InstalledVersion: installed})
	}
	h.mu.Unlock()
	if len(ask) == 0 {
		return found, nil
	}
	results, err := h.Scan(ctx, ask)
	h.mu.Lock()
	defer h.mu.Unlock()
	if err != nil {
		for _, p := range ask {
			h.known[p.Name+"@"+p.InstalledVersion] = known{failed: true, at: now}
		}
		return nil, err
	}
	answered := map[string]bool{}
	for _, r := range results {
		answered[r.Name] = true
		if r.Error != "" || r.Skipped {
			h.known[r.Name+"@"+r.Version] = known{failed: true, at: now}
			continue // not known either way
		}
		bad := len(r.Open) > 0
		found[r.Name] = bad
		h.known[r.Name+"@"+r.Version] = known{vulnerable: bad, at: now}
	}
	for _, p := range ask {
		if !answered[p.Name] {
			h.known[p.Name+"@"+p.InstalledVersion] = known{failed: true, at: now}
		}
	}
	return found, nil
}

func lastVersion(p brew.OutdatedPackage) string {
	if n := len(p.InstalledVersions); n > 0 {
		return strings.TrimSpace(p.InstalledVersions[n-1])
	}
	return ""
}
