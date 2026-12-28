package app

import (
	"context"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
	"mead/internal/store"
	"mead/internal/vulnwatch"
)

func TestVulnMessage(t *testing.T) {
	one := []vulnwatch.Finding{{Name: "wget", Severity: security.VulnSeverityHigh, IDs: []string{"CVE-1", "CVE-2"}}}
	id, title, body := vulnMessage(englishLabels, one)
	if id != "vuln:wget" || title != "New vulnerability in wget" || body != "High severity: CVE-1, CVE-2" {
		t.Errorf("one: %q %q %q", id, title, body)
	}
	many := []vulnwatch.Finding{{Name: "wget"}, {Name: "curl"}, {Name: "jq"}}
	id, title, body = vulnMessage(englishLabels, many)
	if id != "vulns" || title != "New vulnerabilities in 3 packages" || body != "wget, curl, jq" {
		t.Errorf("many: %q %q %q", id, title, body)
	}
	// Labels from an older saved file have no severity words.
	id, _, body = vulnMessage(MenuBarLabels{VulnBody: "{severity}: {ids}", VulnTitle: "{name}"}, one)
	if id != "vuln:wget" || body != "High severity: CVE-1, CVE-2" {
		t.Errorf("fallback: %q %q", id, body)
	}
}

type sent struct{ id, title, body string }

func TestCheckVulnerabilitiesNotifiesOnce(t *testing.T) {
	st := store.NewInMemory()
	_ = st.SetVulnWatch(true, 24)
	now := time.Date(2026, 12, 27, 9, 0, 0, 0, time.UTC)
	results := []security.VulnResult{{Name: "wget", Version: "1", Open: []security.Vulnerability{{ID: "A", Severity: "low"}}, Patched: []security.Vulnerability{}}}
	var got []sent
	a := &App{store: st, menuBar: nil}
	a.notify = &notifier{
		inFront: func() bool { return false },
		allowed: func() (bool, error) { return true, nil },
		send:    func(id, title, body string) error { got = append(got, sent{id, title, body}); return nil },
	}
	a.menuBar, _ = testMenuBar(t)
	w := &vulnwatch.Watcher{
		Settings:  st.VulnWatch,
		Installed: func(context.Context) ([]brew.BrewPackage, error) { return nil, nil },
		Scan:      func(context.Context, []brew.BrewPackage) ([]security.VulnResult, error) { return results, nil },
		Note:      st.NoteAdvisories,
		Checked:   st.NoteVulnChecked,
		Away:      a.notify.away,
		Now:       func() time.Time { return now },
	}
	a.checkVulnerabilities(t.Context(), w) // baseline
	if len(got) != 0 {
		t.Fatalf("baseline notified: %v", got)
	}
	now = now.Add(25 * time.Hour)
	results[0].Open = append(results[0].Open, security.Vulnerability{ID: "B", Severity: "critical"})
	a.checkVulnerabilities(t.Context(), w)
	want := sent{"vuln:wget", "New vulnerability in wget", "Critical severity: B"}
	if len(got) != 1 || got[0] != want {
		t.Fatalf("sent %v, want %v", got, want)
	}
	if a.menuBar.state.vulns != 1 {
		t.Errorf("menu bar vulns = %d", a.menuBar.state.vulns)
	}
	now = now.Add(25 * time.Hour)
	a.checkVulnerabilities(t.Context(), w)
	if len(got) != 1 {
		t.Errorf("told again: %v", got)
	}
}

func TestVulnWatchSettingsViaApp(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	a.menuBar, _ = testMenuBar(t)
	if s := a.VulnWatch(); s.On || s.Hours != 24 || len(s.Choices) != 4 {
		t.Errorf("defaults: %+v", s)
	}
	if err := a.SetVulnWatch(true, 12); err != nil {
		t.Fatal(err)
	}
	a.menuBar.setVulns(2)
	if err := a.SetVulnWatch(false, 12); err != nil {
		t.Fatal(err)
	}
	if s := a.VulnWatch(); s.On || s.Hours != 12 {
		t.Errorf("after: %+v", s)
	}
	if a.menuBar.state.vulns != 0 {
		t.Error("turning off left the badge")
	}
	if err := a.SetVulnWatch(true, 7); err == nil {
		t.Error("accepted 7 hours")
	}
	a.menuBar.addVulns(1)
	a.ClearVulnAlerts()
	if a.menuBar.state.vulns != 0 {
		t.Error("ClearVulnAlerts left the badge")
	}
}

func TestNotifierAway(t *testing.T) {
	var none *notifier
	if !none.away() {
		t.Error("no notifier should count as away so the check still runs")
	}
	if (&notifier{inFront: func() bool { return true }}).away() {
		t.Error("in front is not away")
	}
}

func TestWatchVulnerabilitiesStopsWithTheApp(t *testing.T) {
	st := store.NewInMemory() // off, so a tick does nothing
	a := &App{store: st}
	a.menuBar, _ = testMenuBar(t)
	w := &vulnwatch.Watcher{Settings: st.VulnWatch, Away: func() bool { return true }, Now: time.Now}
	ctx, cancel := context.WithCancel(t.Context())
	tick := make(chan time.Time)
	done := make(chan struct{})
	go func() { a.watchVulnerabilities(ctx, w, tick); close(done) }()
	tick <- time.Now()
	cancel()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("the watch kept running after mead quit")
	}
}
