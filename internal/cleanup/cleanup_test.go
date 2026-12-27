package cleanup

import (
	"strings"
	"testing"
	"time"
)

var now = time.Date(2026, 12, 27, 12, 0, 0, 0, time.UTC)

func ago(d time.Duration) time.Time { return now.Add(-d) }

func TestEvaluate(t *testing.T) {
	installed := ago(400 * day).Unix()
	tests := []struct {
		name   string
		c      Candidate
		reason string
	}{
		{"orphan", Candidate{AsDependency: true}, ReasonOrphan},
		{"dependency something needs is not judged", Candidate{AsDependency: true, NeededBy: []string{"a"}, HasEvidence: true, InstalledAt: installed}, ""},
		{"never used", Candidate{OnRequest: true, HasEvidence: true, InstalledAt: installed, LastUsed: time.Unix(installed, 0).Add(time.Minute)}, ReasonNeverUsed},
		{"never used, no access time at all", Candidate{OnRequest: true, HasEvidence: true, InstalledAt: installed}, ReasonNeverUsed},
		{"installed last week is given time", Candidate{OnRequest: true, HasEvidence: true, InstalledAt: ago(7 * day).Unix()}, ""},
		{"unused for a year", Candidate{OnRequest: true, HasEvidence: true, InstalledAt: installed, LastUsed: ago(200 * day)}, ReasonUnused},
		{"used recently", Candidate{OnRequest: true, HasEvidence: true, InstalledAt: installed, LastUsed: ago(10 * day)}, ""},
		{"used five months ago", Candidate{OnRequest: true, HasEvidence: true, InstalledAt: installed, LastUsed: ago(150 * day)}, ""},
		{"no programs, nothing to judge", Candidate{OnRequest: true, InstalledAt: installed}, ""},
		{"app never opened", Candidate{IsCask: true, OnRequest: true, HasEvidence: true, InstalledAt: installed}, ReasonNeverOpened},
		{"app not opened for 13 months", Candidate{IsCask: true, OnRequest: true, HasEvidence: true, InstalledAt: installed, LastUsed: ago(395 * day)}, ReasonNotOpened},
		{"app opened 6 months ago", Candidate{IsCask: true, OnRequest: true, HasEvidence: true, InstalledAt: installed, LastUsed: ago(180 * day)}, ""},
		{"cask is never an orphan", Candidate{IsCask: true, AsDependency: true, HasEvidence: true, LastUsed: ago(1 * day), InstalledAt: installed}, ""},
		{"unknown install time, old use", Candidate{OnRequest: true, HasEvidence: true, LastUsed: ago(300 * day)}, ReasonUnused},
	}
	for _, tc := range tests {
		reason, why, ok := evaluate(tc.c, now)
		if reason != tc.reason || ok != (tc.reason != "") {
			t.Errorf("%s: got %q (%v), want %q", tc.name, reason, ok, tc.reason)
		}
		if ok && why == "" {
			t.Errorf("%s: no sentence", tc.name)
		}
	}
}

func TestSuggestExcludesAndSorts(t *testing.T) {
	installed := ago(400 * day).Unix()
	old := Candidate{OnRequest: true, HasEvidence: true, InstalledAt: installed, LastUsed: ago(300 * day)}
	with := func(name string, f func(*Candidate)) Candidate {
		c := old
		c.Name = name
		f(&c)
		return c
	}
	cands := []Candidate{
		with("small", func(*Candidate) {}),
		with("big", func(*Candidate) {}),
		with("pinned", func(c *Candidate) { c.Pinned = true }),
		with("needed", func(c *Candidate) { c.NeededBy = []string{"x", "y"} }),
		with("kept", func(c *Candidate) { c.InBrewfile = true }),
		with("starred", func(c *Candidate) { c.Favorite = true }),
		with("daemon", func(c *Candidate) { c.HasService = true }),
		with("busy", func(c *Candidate) { c.LastUsed = ago(day) }),
	}
	sizes := map[string]int64{"small": 10, "big": 5000}
	sugg, excl := Suggest(cands, now, func(c Candidate) int64 { return sizes[c.Name] }, func(n int64) string { return "x" })
	if len(sugg) != 2 || sugg[0].Name != "big" || sugg[1].Name != "small" {
		t.Fatalf("suggestions = %+v", sugg)
	}
	got := map[string]string{}
	for _, e := range excl {
		got[e.Name] = e.Reason
	}
	want := map[string]string{"pinned": ExcludedPinned, "needed": ExcludedNeeded, "kept": ExcludedBrewfile, "starred": ExcludedFavorite, "daemon": ExcludedService}
	if len(got) != len(want) {
		t.Fatalf("excluded = %v", got)
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s excluded as %q, want %q", k, got[k], v)
		}
	}
	if !strings.Contains(sugg[0].Why, "days") || !sugg[0].Leaf || sugg[0].LastUsedAt == 0 {
		t.Errorf("evidence missing: %+v", sugg[0])
	}
}

func TestSuggestMeasuresOnlySuggested(t *testing.T) {
	cands := []Candidate{{Name: "busy", OnRequest: true, HasEvidence: true, LastUsed: ago(day), InstalledAt: ago(400 * day).Unix()}}
	Suggest(cands, now, func(Candidate) int64 { t.Error("measured a package that isn't suggested"); return 0 }, func(int64) string { return "" })
}

func TestParseSpotlightDate(t *testing.T) {
	if got, ok := parseSpotlightDate("2026-11-29 22:11:50 +0000\n"); !ok || got.Unix() != time.Date(2026, 11, 29, 22, 11, 50, 0, time.UTC).Unix() {
		t.Errorf("got %v %v", got, ok)
	}
	for _, s := range []string{"(null)", "", "garbage"} {
		if _, ok := parseSpotlightDate(s); ok {
			t.Errorf("%q parsed", s)
		}
	}
}

func TestKeptIn(t *testing.T) {
	kept := KeptIn("tap \"x/y\"\nbrew \"homebrew/core/wget\"\nbrew \"jq\"\ncask \"firefox\"\nmas \"Xcode\", id: 1\n")
	for _, tc := range []struct {
		name string
		cask bool
		want bool
	}{{"wget", false, true}, {"jq", false, true}, {"firefox", true, true}, {"firefox", false, false}, {"jq", true, false}, {"Xcode", false, false}, {"y", false, false}} {
		if got := kept(tc.name, tc.cask); got != tc.want {
			t.Errorf("kept(%q, %v) = %v", tc.name, tc.cask, got)
		}
	}
	if KeptInFile("/no/such/Brewfile")("jq", false) {
		t.Error("a missing Brewfile keeps nothing")
	}
}
