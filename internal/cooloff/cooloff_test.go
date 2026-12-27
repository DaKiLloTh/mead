package cooloff

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
	"mead/internal/store"
)

var day0 = time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)

func TestDaysLeft(t *testing.T) {
	tests := []struct {
		name string
		now  time.Time
		days int
		want int
	}{
		{"off", day0, 0, 0},
		{"just seen", day0, 3, 3},
		{"a few hours later", day0.Add(5 * time.Hour), 3, 3},
		{"a day later", day0.AddDate(0, 0, 1), 3, 2},
		{"part of a day left counts as a day", day0.AddDate(0, 0, 2).Add(time.Hour), 3, 1},
		{"exactly over", day0.AddDate(0, 0, 3), 3, 0},
		{"long over", day0.AddDate(0, 1, 0), 7, 0},
		{"clock went back", day0.Add(-time.Hour), 1, 2},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := DaysLeft(day0, tt.now, tt.days); got != tt.want {
				t.Errorf("DaysLeft = %d, want %d", got, tt.want)
			}
		})
	}
}

func TestValid(t *testing.T) {
	for _, d := range []int{0, 1, 3, 7, 14} {
		if !Valid(d) {
			t.Errorf("%d isn't valid", d)
		}
	}
	for _, d := range []int{-1, 2, 365} {
		if Valid(d) {
			t.Errorf("%d is valid", d)
		}
	}
}

func seenAt(m map[string]time.Time) Seen {
	return func(key, version string) (time.Time, bool) {
		t, ok := m[key+"@"+version]
		return t, ok
	}
}

func TestApply(t *testing.T) {
	now := day0.AddDate(0, 0, 2) // two days after day0
	pkgs := []brew.OutdatedPackage{
		{Name: "old", CurrentVersion: "2"},                                       // seen long ago
		{Name: "recent", CurrentVersion: "5"},                                    // seen 2 days ago, 3 day wait
		{Name: "unseen", CurrentVersion: "1"},                                    // not seen yet
		{Name: "app", IsCask: true, CurrentVersion: "9"},                         // casks wait too
		{Name: "newer", CurrentVersion: "6"},                                     // seen, but a different version
		{Name: "patched", CurrentVersion: "4", InstalledVersions: []string{"3"}}, // fixes a vulnerability
	}
	seen := seenAt(map[string]time.Time{
		"formula:old@2":     day0.AddDate(0, -1, 0),
		"formula:recent@5":  day0,
		"cask:app@9":        day0,
		"formula:newer@5":   day0,
		"formula:patched@4": day0,
	})
	var asked []string
	vulnerable := func(_ context.Context, held []brew.OutdatedPackage) (map[string]bool, error) {
		for _, p := range held {
			asked = append(asked, p.Name)
		}
		return map[string]bool{"patched": true}, nil
	}
	got := Apply(t.Context(), pkgs, 3, now, seen, vulnerable)
	held := map[string]int{}
	for _, p := range got {
		held[p.Name] = p.HeldDays
	}
	want := map[string]int{"old": 0, "recent": 1, "unseen": 3, "app": 1, "newer": 3, "patched": 0}
	if !reflect.DeepEqual(held, want) {
		t.Errorf("held days = %v, want %v", held, want)
	}
	if !got[5].SecurityFix || got[1].SecurityFix {
		t.Errorf("security fix flags wrong: %+v", got)
	}
	// Casks aren't scanned, and neither is what's ready.
	if !reflect.DeepEqual(asked, []string{"recent", "unseen", "newer", "patched"}) {
		t.Errorf("scanned %v", asked)
	}
	if pkgs[1].HeldDays != 0 {
		t.Error("the list that was passed in was changed")
	}
}

func TestApplyOff(t *testing.T) {
	pkgs := []brew.OutdatedPackage{{Name: "a", CurrentVersion: "1"}}
	scanned := false
	got := Apply(t.Context(), pkgs, 0, day0, seenAt(nil), func(context.Context, []brew.OutdatedPackage) (map[string]bool, error) {
		scanned = true
		return nil, nil
	})
	if got[0].HeldDays != 0 || scanned {
		t.Errorf("held while off: %+v, scanned %v", got, scanned)
	}
}

func TestApplyKeepsHoldWhenScanFails(t *testing.T) {
	pkgs := []brew.OutdatedPackage{{Name: "a", CurrentVersion: "1"}}
	got := Apply(t.Context(), pkgs, 3, day0, seenAt(nil), func(context.Context, []brew.OutdatedPackage) (map[string]bool, error) {
		return nil, errors.New("offline")
	})
	if got[0].HeldDays != 3 || got[0].SecurityFix {
		t.Errorf("got %+v", got[0])
	}
	// Without anything to check with, it's the same.
	if got := Apply(t.Context(), pkgs, 3, day0, seenAt(nil), nil); got[0].HeldDays != 3 {
		t.Errorf("got %+v", got[0])
	}
}

func TestRecordStartsTheClockOnce(t *testing.T) {
	s := store.NewInMemory()
	pkgs := []brew.OutdatedPackage{{Name: "wget", CurrentVersion: "2"}}
	Record(s, pkgs, day0)
	Record(s, pkgs, day0.AddDate(0, 0, 5))
	if got, ok := s.FirstSeen("formula:wget", "2"); !ok || !got.Equal(day0) {
		t.Errorf("first seen = %v, %v", got, ok)
	}
	pkgs[0].CurrentVersion = "3"
	Record(s, pkgs, day0.AddDate(0, 0, 6))
	if got, _ := s.FirstSeen("formula:wget", "3"); !got.Equal(day0.AddDate(0, 0, 6)) {
		t.Errorf("a newer version kept the old clock: %v", got)
	}
	if _, ok := s.FirstSeen("formula:wget", "2"); ok {
		t.Error("the old version is still noted")
	}
}

func TestHolderAsksOnceAndLeavesOutErrors(t *testing.T) {
	now := day0
	calls := 0
	h := &Holder{
		Settings: func() int { return 3 },
		Seen:     seenAt(nil),
		Now:      func() time.Time { return now },
		Scan: func(_ context.Context, pkgs []brew.BrewPackage) ([]security.VulnResult, error) {
			calls++
			var out []security.VulnResult
			for _, p := range pkgs {
				switch p.Name {
				case "curl":
					out = append(out, security.VulnResult{Name: "curl", Version: p.InstalledVersion, Open: []security.Vulnerability{{ID: "CVE-1"}}})
				case "flaky":
					out = append(out, security.VulnResult{Name: "flaky", Version: p.InstalledVersion, Error: "network"})
				default:
					out = append(out, security.VulnResult{Name: p.Name, Version: p.InstalledVersion, Open: []security.Vulnerability{}})
				}
			}
			return out, nil
		},
	}
	pkgs := []brew.OutdatedPackage{
		{Name: "curl", CurrentVersion: "9", InstalledVersions: []string{"8"}},
		{Name: "jq", CurrentVersion: "2", InstalledVersions: []string{"1"}},
		{Name: "flaky", CurrentVersion: "2", InstalledVersions: []string{"1"}},
	}
	got := h.Apply(t.Context(), pkgs)
	if got[0].HeldDays != 0 || !got[0].SecurityFix || got[1].HeldDays != 3 || got[2].HeldDays != 3 {
		t.Errorf("got %+v", got)
	}
	h.Apply(t.Context(), pkgs)
	if calls != 1 { // the one that couldn't be checked waits a while before it's asked again
		t.Errorf("scanned %d times", calls)
	}
	now = now.Add(failedTTL + time.Minute)
	h.Apply(t.Context(), pkgs)
	if calls != 2 { // only the one that failed
		t.Errorf("scanned %d times", calls)
	}
	now = now.Add(2 * time.Hour) // an answer is only good for a while
	h.Apply(t.Context(), pkgs)
	if calls != 3 {
		t.Errorf("scanned %d times", calls)
	}
}

// A formula named like a cask must not lend it its vulnerability.
func TestApplyLeavesAKeyedCaskAloneWhenAFormulaHasTheSameName(t *testing.T) {
	pkgs := []brew.OutdatedPackage{
		{Name: "x", CurrentVersion: "2"},
		{Name: "x", IsCask: true, CurrentVersion: "2"},
	}
	got := Apply(t.Context(), pkgs, 3, day0, seenAt(nil), func(context.Context, []brew.OutdatedPackage) (map[string]bool, error) {
		return map[string]bool{"x": true}, nil
	})
	if got[0].HeldDays != 0 || !got[0].SecurityFix {
		t.Errorf("formula: %+v", got[0])
	}
	if got[1].HeldDays != 3 || got[1].SecurityFix {
		t.Errorf("cask: %+v", got[1])
	}
}

// brew vulns reports a tap's formula by its full name, so that's what the
// scan is given, and the answer matches the outdated list's name for it.
func TestHolderChecksTapFormulaeByFullName(t *testing.T) {
	h := &Holder{
		Settings: func() int { return 3 },
		Seen:     seenAt(nil),
		Now:      func() time.Time { return day0 },
		Scan: func(_ context.Context, pkgs []brew.BrewPackage) ([]security.VulnResult, error) {
			var out []security.VulnResult
			for _, p := range pkgs {
				open := []security.Vulnerability{}
				if p.FullName == "hashicorp/tap/terraform" {
					open = append(open, security.Vulnerability{ID: "CVE-2"})
				}
				out = append(out, security.VulnResult{Name: p.Name, Version: p.InstalledVersion, Open: open})
			}
			return out, nil
		},
	}
	got := h.Apply(t.Context(), []brew.OutdatedPackage{{Name: "hashicorp/tap/terraform", CurrentVersion: "2", InstalledVersions: []string{"1"}}})
	if got[0].HeldDays != 0 || !got[0].SecurityFix {
		t.Errorf("got %+v", got[0])
	}
}

// A scan that fails outright isn't repeated on every refresh.
func TestHolderDoesNotRepeatAFailedScan(t *testing.T) {
	now := day0
	calls := 0
	h := &Holder{
		Settings: func() int { return 3 },
		Seen:     seenAt(nil),
		Now:      func() time.Time { return now },
		Scan: func(context.Context, []brew.BrewPackage) ([]security.VulnResult, error) {
			calls++
			return nil, errors.New("no brew vulns")
		},
	}
	pkgs := []brew.OutdatedPackage{{Name: "jq", CurrentVersion: "2", InstalledVersions: []string{"1"}}}
	for range 5 {
		now = now.Add(time.Minute)
		if got := h.Apply(t.Context(), pkgs); got[0].HeldDays != 3 {
			t.Fatalf("a failed scan lifted the hold: %+v", got[0])
		}
	}
	if calls != 1 {
		t.Errorf("scanned %d times in 5 minutes", calls)
	}
	now = now.Add(failedTTL)
	h.Apply(t.Context(), pkgs)
	if calls != 2 {
		t.Errorf("scanned %d times after the wait", calls)
	}
}
