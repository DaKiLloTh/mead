package app

import (
	"context"
	"sort"
	"time"

	"mead/internal/brew"
	"mead/internal/discover"
)

// discoverLimit is how many packages of each kind Discover lists.
const discoverLimit = 40

// enrichResults fills in a package's description and version. A variable so
// tests can avoid running brew.
var enrichResults = brew.EnrichResults

// DiscoverResult is one Discover list.
type DiscoverResult struct {
	Items []brew.SearchResult `json:"items"`
	// Stale is true when the network was unreachable and an older cached
	// copy of the analytics is shown.
	Stale bool `json:"stale"`
	// FetchedAt is when the analytics were downloaded (RFC 3339).
	FetchedAt string `json:"fetchedAt"`
}

// Discover lists popular ("popular") or fast-rising ("trending") formulae
// and casks from Homebrew's public install analytics.
func (a *App) Discover(kind string) (DiscoverResult, error) {
	if !a.store.DiscoverEnabled() {
		return DiscoverResult{}, discover.ErrDisabled
	}
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	pick := a.discover.Popular
	if kind == "trending" {
		pick = a.discover.Trending
	}
	var entries []discover.Entry
	var res DiscoverResult
	var oldest time.Time
	for _, isCask := range []bool{false, true} {
		r, err := pick(ctx, isCask, discoverLimit)
		if err != nil {
			return DiscoverResult{}, err
		}
		entries = append(entries, r.Entries...)
		res.Stale = res.Stale || r.Stale
		if oldest.IsZero() || r.FetchedAt.Before(oldest) {
			oldest = r.FetchedAt
		}
	}
	res.FetchedAt = oldest.Format(time.RFC3339)
	res.Items = entriesToResults(entries, kind == "trending")
	enrichResults(ctx, res.Items)
	return res, nil
}

// entriesToResults merges the formula and cask lists into one, ordered by
// growth for Trending and by installs for Popular.
func entriesToResults(entries []discover.Entry, byGrowth bool) []brew.SearchResult {
	sorted := append([]discover.Entry(nil), entries...)
	less := func(x, y discover.Entry) bool { return x.Count > y.Count }
	if byGrowth {
		less = func(x, y discover.Entry) bool { return x.Growth > y.Growth }
	}
	sort.SliceStable(sorted, func(i, j int) bool { return less(sorted[i], sorted[j]) })
	out := make([]brew.SearchResult, 0, len(sorted))
	for _, e := range sorted {
		out = append(out, brew.SearchResult{Name: e.Name, IsCask: e.IsCask, Installs: e.Count, Growth: e.Growth})
	}
	return out
}

// SearchPopularity returns each package's installs over the last 30 days,
// keyed "formula:name" or "cask:name", for sorting Search by popularity.
func (a *App) SearchPopularity() (map[string]int, error) {
	if !a.store.DiscoverEnabled() {
		return nil, discover.ErrDisabled
	}
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	out := map[string]int{}
	for _, isCask := range []bool{false, true} {
		m, err := a.discover.Counts(ctx, isCask)
		if err != nil {
			return nil, err
		}
		for name, n := range m {
			out[popularityKey(name, isCask)] = n
		}
	}
	return out, nil
}

func popularityKey(name string, isCask bool) string {
	if isCask {
		return "cask:" + name
	}
	return "formula:" + name
}

// DiscoverEnabled reports whether Discover may download analytics.
func (a *App) DiscoverEnabled() bool { return a.store.DiscoverEnabled() }

// SetDiscoverEnabled turns Discover's downloads on or off.
func (a *App) SetDiscoverEnabled(on bool) error { return a.store.SetDiscoverEnabled(on) }
