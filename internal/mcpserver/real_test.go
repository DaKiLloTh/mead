package mcpserver

import (
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
	"mead/internal/store"
)

var data = store.UserData{
	Favorites: map[string]bool{"formula:wget": true},
	Tags:      map[string][]string{"cask:firefox": {"web"}},
	Notes:     map[string]string{"formula:wget": "pinned for a script"},
	Snoozed: map[string]string{
		"formula:node": time.Now().Add(time.Hour).Format(time.RFC3339),
		"formula:jq":   time.Now().Add(-time.Hour).Format(time.RFC3339),
	},
	Settings: store.Settings{CaskAppDir: "~/Applications"},
}

func TestInstalled(t *testing.T) {
	got := installed([]brew.BrewPackage{
		{Name: "wget", InstalledVersion: "1.25", Version: "1.26", Outdated: true, Desc: "fetch"},
		{Name: "firefox", IsCask: true, Version: "140"},
		{Name: "jq", InstalledVersion: "1.6", Version: "1.7", Outdated: true},
		{Name: "git", InstalledVersion: "2.1", Version: "2.1"},
		{Name: "slack", IsCask: true, Version: "4.0", InstalledVersion: "3.9"},
	}, data, map[string]string{"formula:wget": "1.27", "cask:slack": "4.1"})
	want := []Package{
		{Name: "wget", Version: "1.25", Description: "fetch", Outdated: true, LatestVersion: "1.27", Favorite: true},
		{Name: "firefox", Cask: true, Version: "140", Tags: []string{"web"}},
		{Name: "jq", Version: "1.6", Outdated: true, LatestVersion: "1.7"},
		{Name: "git", Version: "2.1"},
		{Name: "slack", Cask: true, Version: "3.9", Outdated: true, LatestVersion: "4.1"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("installed = %+v", got)
	}
}

func TestUpdates(t *testing.T) {
	got := updates([]brew.OutdatedPackage{
		{Name: "node", InstalledVersions: []string{"22.1", "22.2"}, CurrentVersion: "24"},
		{Name: "jq", CurrentVersion: "1.8", Pinned: true},
		{Name: "git", CurrentVersion: "3", HeldDays: 2},
		{Name: "curl", CurrentVersion: "9", SecurityFix: true},
	}, data)
	want := []Update{
		{Name: "node", Installed: "22.2", Latest: "24", Snoozed: true},
		{Name: "jq", Latest: "1.8", Pinned: true},
		{Name: "git", Latest: "3", HeldDays: 2},
		{Name: "curl", Latest: "9", SecurityFix: true},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("updates = %+v", got)
	}
}

func TestSearchResultsAndDetails(t *testing.T) {
	if got := searchResults([]brew.SearchResult{{Name: "jq", Desc: "json", Version: "1.8"}}); !reflect.DeepEqual(got, []Package{{Name: "jq", Version: "1.8", Description: "json"}}) {
		t.Errorf("searchResults = %+v", got)
	}
	d := details(&brew.BrewPackage{Name: "wget", Version: "1.25", Installed: true, Homepage: "h", License: "GPL", Dependencies: []string{"openssl@3"}, Caveats: "c"}, data, nil)
	if d.Note != "pinned for a script" || !d.Favorite || !d.Installed || d.License != "GPL" || d.Dependencies[0] != "openssl@3" {
		t.Errorf("details = %+v", d)
	}
}

func TestDetailsLatestVersion(t *testing.T) {
	d := details(&brew.BrewPackage{Name: "wget", InstalledVersion: "1.25", Version: "1.26", Outdated: true}, data, map[string]string{"formula:wget": "1.27"})
	if !d.Outdated || d.LatestVersion != "1.27" {
		t.Errorf("details = %+v", d)
	}
	d = details(&brew.BrewPackage{Name: "wget", InstalledVersion: "1.25", Version: "1.26", Outdated: true}, data, nil)
	if d.LatestVersion != "1.26" {
		t.Errorf("fallback = %+v", d)
	}
	if d = details(&brew.BrewPackage{Name: "wget", Version: "1.25"}, data, nil); d.LatestVersion != "" {
		t.Errorf("current package = %+v", d)
	}
}

func TestVulnerable(t *testing.T) {
	got := vulnerable([]security.VulnResult{
		{Name: "curl", Version: "8", Open: []security.Vulnerability{{ID: "CVE-1", Severity: "high", Summary: "bad"}, {ID: "CVE-2", Severity: "low"}}},
		{Name: "jq", Open: []security.Vulnerability{}},
	})
	want := []Vulnerable{{Name: "curl", Version: "8", Advisory: []string{"CVE-1 (high): bad", "CVE-2 (low)"}}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("vulnerable = %+v", got)
	}
}

func TestVerification(t *testing.T) {
	got := verification([]brew.VerifyResult{
		{Name: "a", Status: brew.VerifyVerified}, {Name: "b", Status: brew.VerifyVerified},
		{Name: "c", Status: brew.VerifyFailed, Reason: "digest mismatch"},
		{Name: "d", Status: brew.VerifyOtherTap},
	})
	want := &Verification{Verified: 2, Failed: []string{"c: digest mismatch"}, NotChecked: []string{"d"}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("verification = %+v", got)
	}
}

func TestNotesStayPrivateWhenNotShared(t *testing.T) {
	path := filepath.Join(t.TempDir(), "assistants.json")
	r := &Real{UserData: func() store.UserData { return data }, PermissionsPath: path}
	if d := r.data(); d.Notes["formula:wget"] == "" {
		t.Error("notes are hidden by default")
	}
	p := DefaultPermissions()
	p.ShareNotes = false
	_ = SavePermissions(path, p)
	d := r.data()
	if d.Notes != nil || d.Tags != nil || d.Favorites != nil {
		t.Errorf("unshared data = %+v", d)
	}
	if !snoozeActiveIn(d, "formula:node") {
		t.Error("snoozes should still be there")
	}
}

func snoozeActiveIn(d store.UserData, key string) bool { return store.SnoozeActive(d.Snoozed[key]) }

func TestHeldUsesWhatTheAppSaw(t *testing.T) {
	seen := time.Now().Add(-4 * 24 * time.Hour)
	d := store.UserData{
		Settings:  store.Settings{CoolOffDays: 3},
		FirstSeen: map[string]store.SeenVersion{"formula:old": {Version: "2", At: seen.Format(time.RFC3339)}},
	}
	r := &Real{}
	got := r.held(t.Context(), []brew.OutdatedPackage{
		{Name: "old", CurrentVersion: "2"},
		{Name: "unseen", IsCask: true, CurrentVersion: "1"},
	}, d)
	if got[0].HeldDays != 0 || got[1].HeldDays != 3 {
		t.Errorf("held = %+v", got)
	}
	d.Settings.CoolOffDays = 0
	if got := r.held(t.Context(), []brew.OutdatedPackage{{Name: "unseen", CurrentVersion: "1"}}, d); got[0].HeldDays != 0 {
		t.Errorf("held while off: %+v", got)
	}
}

func TestDetailsDeprecation(t *testing.T) {
	if d := details(&brew.BrewPackage{Name: "wget"}, data, nil); d.Deprecation != nil {
		t.Errorf("a current package has no deprecation: %+v", d.Deprecation)
	}
	d := details(&brew.BrewPackage{Name: "old", Deprecation: &brew.Deprecation{Reason: "unmaintained", DeprecatedOn: "2025-01-02", DisableOn: "2026-01-02", Replacement: "new"}}, data, nil)
	want := &Deprecation{Status: "deprecated", Reason: "unmaintained", DeprecatedOn: "2025-01-02", DisableOn: "2026-01-02", Replacement: "new"}
	if !reflect.DeepEqual(d.Deprecation, want) {
		t.Errorf("deprecation = %+v", d.Deprecation)
	}
	d = details(&brew.BrewPackage{Name: "gone", IsCask: true, Deprecation: &brew.Deprecation{Disabled: true, ReplacementIsCask: true, Replacement: "x"}}, data, nil)
	if d.Deprecation.Status != "disabled" || !d.Deprecation.ReplacementCask {
		t.Errorf("disabled = %+v", d.Deprecation)
	}
}
