package app

import (
	"context"
	"errors"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/menubar"
)

func TestMenuBarView(t *testing.T) {
	tests := []struct {
		name       string
		state      menuBarState
		badge      string
		lines      []string
		canUpgrade bool
	}{
		{"starting", menuBarState{checking: true}, "", []string{"Checking for updates…"}, false},
		{"never managed to check", menuBarState{failed: true}, "", []string{"Couldn't check for updates"}, false},
		{"up to date", menuBarState{checked: true}, "", []string{"Everything is up to date."}, false},
		{"updates waiting", menuBarState{checked: true, count: 3}, "3", []string{"Updates available: 3"}, true},
		{"checking again", menuBarState{checked: true, count: 3, checking: true}, "3", []string{"Updates available: 3"}, false},
		{"the last check failed", menuBarState{checked: true, count: 3, failed: true}, "3", []string{"Updates available: 3", "Couldn't check for updates"}, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			v := tt.state.view(englishLabels)
			var lines []string
			canUpgrade := false
			for _, item := range v.items {
				if item.ID == menuUpgradeAll {
					canUpgrade = !item.Disabled
				} else if item.ID == "" && !item.Separator {
					lines = append(lines, item.Label)
				}
			}
			if v.badge != tt.badge || v.alert != (tt.badge != "") || !reflect.DeepEqual(lines, tt.lines) || canUpgrade != tt.canUpgrade {
				t.Errorf("view = %+v", v)
			}
		})
	}
}

// testMenuBar returns an item that records what it shows.
func testMenuBar(t *testing.T) (b *menuBar, shown *[]string) {
	t.Helper()
	shown = &[]string{}
	b = newMenuBar(filepath.Join(t.TempDir(), "mead", "labels.json"), nil)
	b.show = func(v menuBarView) { *shown = append(*shown, v.items[0].Label) }
	b.hide = func() { *shown = append(*shown, "hidden") }
	return b, shown
}

func TestMenuBarOnlyShowsWhileOn(t *testing.T) {
	b, shown := testMenuBar(t)
	b.setUpdates([]string{"wget"})
	if len(*shown) != 0 {
		t.Errorf("shown while off: %v", *shown)
	}
	b.change(func(b *menuBar) { b.on = true })
	b.change(func(b *menuBar) { b.on = false })
	b.setUpdates(nil)
	if want := []string{"Updates available: 1", "hidden"}; !reflect.DeepEqual(*shown, want) {
		t.Errorf("shown = %q, want %q", *shown, want)
	}
	var none *menuBar
	if none.isOn() {
		t.Error("an app that hasn't started has a menu bar item")
	}
}

func TestMenuBarLabelsAreKept(t *testing.T) {
	b, shown := testMenuBar(t)
	b.on = true
	a := &App{menuBar: b}
	if err := a.SetMenuBarLabels(MenuBarLabels{Available: "{number} Updates", Open: "mead öffnen"}); err != nil {
		t.Fatal(err)
	}
	b.setUpdates([]string{"a", "b"})
	if got := (*shown)[len(*shown)-1]; got != "2 Updates" {
		t.Errorf("shown = %q", got)
	}
	if got := newMenuBar(b.labelsFile, nil).labels.Open; got != "mead öffnen" {
		t.Errorf("after a restart = %q", got)
	}
}

func TestUpdateCheck(t *testing.T) {
	b, _ := testMenuBar(t)
	b.on = true
	var outdated []brew.OutdatedPackage
	var failure error
	var sent []string
	check := updateCheck{
		refresh:  func(context.Context) error { return errors.New("offline") }, // not fatal
		outdated: func(context.Context, brew.Greedy) ([]brew.OutdatedPackage, error) { return outdated, failure },
		snoozed:  func(name string, _ bool) bool { return name == "snoozed" },
		notify: func(id, title, body string) error {
			sent = append(sent, strings.Join([]string{id, title, body}, "|"))
			return errors.New("not allowed") // only logged
		},
	}
	step := func(name string, want []string, state menuBarState, packages ...string) {
		t.Helper()
		outdated, sent = nil, nil
		for _, p := range packages {
			held := 0
			if p == "held" {
				held = 2
			}
			outdated = append(outdated, brew.OutdatedPackage{Name: p, HeldDays: held})
		}
		check.run(t.Context(), b)
		if !reflect.DeepEqual(sent, want) || b.state != state {
			t.Errorf("%s: sent = %q, state = %+v", name, sent, b.state)
		}
	}
	step("new updates", []string{"updates|Updates available: 2|a, b"}, menuBarState{count: 2, checked: true}, "a", "b", "snoozed", "held")
	step("nothing new", nil, menuBarState{count: 2, checked: true}, "a", "b")
	step("one more", []string{"updates|Updates available: 3|c"}, menuBarState{count: 3, checked: true}, "a", "b", "c")
	failure = errors.New("brew broke")
	step("a failure keeps the count", nil, menuBarState{count: 3, checked: true, failed: true})
	failure = nil
	b.setUpdates([]string{"d"}) // the user saw this one in mead's window
	step("already seen", nil, menuBarState{count: 1, checked: true}, "d")
}

func TestListNames(t *testing.T) {
	if got := listNames([]string{"a", "b"}); got != "a, b" {
		t.Error(got)
	}
	if got := listNames([]string{"a", "b", "c", "d", "e", "f", "g"}); got != "a, b, c, d, e, +2" {
		t.Error(got)
	}
}

func TestMenuBarNeedsAReleasedMead(t *testing.T) {
	a := &App{}
	if got := a.MenuBarStatus(); got != (menubar.Status{}) {
		t.Errorf("status = %+v", got)
	}
	if err := a.SetMenuBarEnabled(true); err == nil {
		t.Error("turned on in a test build")
	}
}

func TestMenuBarViewWithVulnerabilities(t *testing.T) {
	v := menuBarState{checked: true, vulns: 2}.view(englishLabels)
	if !v.alert || v.badge != "!" {
		t.Errorf("only vulnerabilities: alert = %v, badge = %q", v.alert, v.badge)
	}
	found := false
	for _, item := range v.items {
		if item.ID == menuSecurity {
			found = item.Label == "New vulnerabilities: 2" && !item.Disabled
		}
	}
	if !found {
		t.Errorf("no Security item in %+v", v.items)
	}
	v = menuBarState{checked: true, count: 3, vulns: 1}.view(englishLabels)
	if v.badge != "3" {
		t.Errorf("updates and vulnerabilities: badge = %q", v.badge)
	}
	v = menuBarState{checked: true}.view(englishLabels)
	for _, item := range v.items {
		if item.ID == menuSecurity {
			t.Error("Security item with nothing new")
		}
	}
}

func TestMenuBarVulnCount(t *testing.T) {
	b, _ := testMenuBar(t)
	b.addVulns(2)
	b.addVulns(1)
	if b.state.vulns != 3 {
		t.Errorf("vulns = %d", b.state.vulns)
	}
	b.setVulns(0)
	if b.state.vulns != 0 {
		t.Errorf("vulns = %d after clearing", b.state.vulns)
	}
	var none *menuBar
	none.setVulns(1) // no menu bar, as in a test
	none.addVulns(1)
}
