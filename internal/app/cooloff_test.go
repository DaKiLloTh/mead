package app

import (
	"context"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/cooloff"
	"mead/internal/security"
	"mead/internal/store"
)

// holdingApp is an app with a wait of days and a vulnerability check that
// finds curl vulnerable.
func holdingApp(t *testing.T, days int) *App {
	t.Helper()
	st := store.NewInMemory()
	if err := st.SetCoolOffDays(days); err != nil {
		t.Fatal(err)
	}
	a := &App{store: st}
	a.holder = &cooloff.Holder{
		Settings: st.CoolOffDays,
		Seen:     st.FirstSeen,
		Now:      time.Now,
		Scan: func(_ context.Context, pkgs []brew.BrewPackage) ([]security.VulnResult, error) {
			var out []security.VulnResult
			for _, p := range pkgs {
				open := []security.Vulnerability{}
				if p.Name == "curl" {
					open = append(open, security.Vulnerability{ID: "CVE-1"})
				}
				out = append(out, security.VulnResult{Name: p.Name, Version: p.InstalledVersion, Open: open})
			}
			return out, nil
		},
	}
	a.holdOnce.Do(func() {})
	return a
}

func TestOutdatedHoldsNewVersions(t *testing.T) {
	a := holdingApp(t, 3)
	pkgs := []brew.OutdatedPackage{
		{Name: "wget", CurrentVersion: "2", InstalledVersions: []string{"1"}},
		{Name: "curl", CurrentVersion: "9", InstalledVersions: []string{"8"}},
		{Name: "firefox", IsCask: true, CurrentVersion: "140"},
	}
	got := a.withHolds(t.Context(), pkgs)
	if got[0].HeldDays != 3 || got[1].HeldDays != 0 || !got[1].SecurityFix || got[2].HeldDays != 3 {
		t.Fatalf("got %+v", got)
	}
	// The clock started when they were first seen, and keeps running.
	if _, ok := a.store.FirstSeen("formula:wget", "2"); !ok {
		t.Error("the version wasn't noted")
	}
	if again := a.withHolds(t.Context(), pkgs); again[0].HeldDays != 3 {
		t.Errorf("again: %+v", again)
	}
}

func TestOutdatedIsNotHeldByDefault(t *testing.T) {
	a := holdingApp(t, 0)
	got := a.withHolds(t.Context(), []brew.OutdatedPackage{{Name: "wget", CurrentVersion: "2"}})
	if got[0].HeldDays != 0 {
		t.Errorf("got %+v", got)
	}
}

func TestUpgradeAllLeavesOutWhatIsHeld(t *testing.T) {
	a := holdingApp(t, 3)
	pkgs := a.withHolds(t.Context(), []brew.OutdatedPackage{
		{Name: "wget", CurrentVersion: "2", InstalledVersions: []string{"1"}},
		{Name: "curl", CurrentVersion: "9", InstalledVersions: []string{"8"}},
		{Name: "jq", CurrentVersion: "2", InstalledVersions: []string{"1"}},
	})
	_ = a.store.Snooze("formula:jq", time.Now().Add(time.Hour))
	skip := leftAlone(pkgs, a.store.IsSnoozed)
	cmds := brew.UpgradeAllCommands(pkgs, skip, brew.Greedy{}, "")
	if len(cmds) != 1 || len(cmds[0]) != 3 || cmds[0][2] != "curl" {
		t.Errorf("commands = %v", cmds)
	}
	// With everything held there's nothing to run.
	only := []brew.OutdatedPackage{{Name: "wget", HeldDays: 2}}
	if cmds := brew.UpgradeAllCommands(only, leftAlone(only, a.store.IsSnoozed), brew.Greedy{}, ""); len(cmds) != 0 {
		t.Errorf("commands = %v", cmds)
	}
}

func TestSetCoolOffDays(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	if err := a.SetCoolOffDays(7); err != nil || a.CoolOffDays() != 7 {
		t.Errorf("7 days: %v, %d", err, a.CoolOffDays())
	}
	if err := a.SetCoolOffDays(5); err == nil || a.CoolOffDays() != 7 {
		t.Errorf("5 days: %v, %d", err, a.CoolOffDays())
	}
	if err := a.SetCoolOffDays(0); err != nil || a.CoolOffDays() != 0 {
		t.Errorf("off: %v, %d", err, a.CoolOffDays())
	}
}
