package uimap

import (
	"strings"
	"testing"
)

func TestEntriesAreWellFormed(t *testing.T) {
	seen := map[string]bool{}
	for _, e := range All() {
		if e.ID == "" || e.View == "" || e.Label == "" || e.Does == "" {
			t.Errorf("%+v needs an id, view, label and description", e)
		}
		if seen[e.ID] {
			t.Errorf("%s is listed twice", e.ID)
		}
		seen[e.ID] = true
		if strings.ContainsAny(e.ID, " \"'") {
			t.Errorf("%q can't be used in a selector", e.ID)
		}
	}
}

func TestViewsAreTheSidebarOnes(t *testing.T) {
	views := Views()
	if len(views) != 15 {
		t.Fatalf("views = %v", views)
	}
	if !IsView("maintenance") || IsView("assistant") || IsView("nope") {
		t.Error("IsView is wrong")
	}
}

func TestByID(t *testing.T) {
	e, ok := ByID("updates-upgrade-all")
	if !ok || e.View != "updates" || e.Label != "Upgrade all" {
		t.Errorf("got %+v, %v", e, ok)
	}
	if _, ok := ByID("nope"); ok {
		t.Error("found a made-up id")
	}
}

func TestSearchFindsByQuestion(t *testing.T) {
	for query, want := range map[string]string{
		"where do I run brew doctor":     "maintenance-doctor",
		"how do I snooze an update":      "updates-row-snooze",
		"upgrade everything":             "updates-upgrade-all",
		"where is the download cache":    "dashboard-stat-cache",
		"turn on the chat":               "settings-chat",
		"how do I clean up old versions": "maintenance-cleanup",
	} {
		got := Search(query, 5)
		found := false
		for _, e := range got {
			found = found || e.ID == want
		}
		if !found {
			t.Errorf("%q: want %s in %v", query, want, got)
		}
	}
	if got := Search("zzzz qqqq", 5); len(got) != 0 {
		t.Errorf("nonsense matched %v", got)
	}
	if got := Search("upgrade", 2); len(got) != 2 {
		t.Errorf("limit not applied: %d", len(got))
	}
}

func TestNewerScreensCanBePointedAt(t *testing.T) {
	for id, view := range map[string]string{
		"snapshots-take":            "maintenance",
		"snapshots-auto":            "maintenance",
		"snapshots-row-compare":     "maintenance",
		"snapshots-row-restore":     "maintenance",
		"casks-check":               "maintenance",
		"casks-row-reinstall":       "maintenance",
		"casks-row-remove":          "maintenance",
		"casks-row-remove-entry":    "maintenance",
		"casks-row-skip":            "maintenance",
		"install-options":           "dialog:install-preview",
		"install-command":           "dialog:install-preview",
		"detail-commands":           "dialog:package",
		"maintenance-arm-move-plan": "maintenance",
		"maintenance-version-sync":  "maintenance",
		"security-tabs":             "security",
	} {
		e, ok := ByID(id)
		if !ok || e.View != view {
			t.Errorf("%s: got %+v, %v; want view %s", id, e, ok, view)
		}
	}
	tabs, _ := ByID("maintenance-tabs")
	for _, name := range []string{"Snapshots", "Move to a new Mac", "Config", "Repair"} {
		if !strings.Contains(tabs.Does, name) {
			t.Errorf("maintenance-tabs does not mention %s: %s", name, tabs.Does)
		}
	}
	for query, want := range map[string]string{
		"take a snapshot":          "snapshots-take",
		"check broken casks":       "casks-check",
		"build from source option": "install-options",
	} {
		found := false
		for _, e := range Search(query, 5) {
			found = found || e.ID == want
		}
		if !found {
			t.Errorf("%q: want %s", query, want)
		}
	}
}
