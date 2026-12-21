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
	}, data)
	want := []Package{
		{Name: "wget", Version: "1.25", Description: "fetch", Outdated: true, Favorite: true},
		{Name: "firefox", Cask: true, Version: "140", Tags: []string{"web"}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("installed = %+v", got)
	}
}

func TestUpdates(t *testing.T) {
	got := updates([]brew.OutdatedPackage{
		{Name: "node", InstalledVersions: []string{"22.1", "22.2"}, CurrentVersion: "24"},
		{Name: "jq", CurrentVersion: "1.8", Pinned: true},
	}, data)
	want := []Update{
		{Name: "node", Installed: "22.2", Latest: "24", Snoozed: true},
		{Name: "jq", Latest: "1.8", Pinned: true},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("updates = %+v", got)
	}
}

func TestSearchResultsAndDetails(t *testing.T) {
	if got := searchResults([]brew.SearchResult{{Name: "jq", Desc: "json", Version: "1.8"}}); !reflect.DeepEqual(got, []Package{{Name: "jq", Version: "1.8", Description: "json"}}) {
		t.Errorf("searchResults = %+v", got)
	}
	d := details(&brew.BrewPackage{Name: "wget", Version: "1.25", Installed: true, Homepage: "h", License: "GPL", Dependencies: []string{"openssl@3"}, Caveats: "c"}, data)
	if d.Note != "pinned for a script" || !d.Favorite || !d.Installed || d.License != "GPL" || d.Dependencies[0] != "openssl@3" {
		t.Errorf("details = %+v", d)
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

func TestChangeArgs(t *testing.T) {
	for _, tc := range []struct {
		action, name string
		cask         bool
		dir          string
		want         []string
	}{
		{"install", "jq", false, "~/Applications", []string{"install", "jq"}},
		{"install", "firefox", true, "~/Applications", []string{"install", "--cask", "--appdir=~/Applications", "firefox"}},
		{"upgrade", "firefox", true, "", []string{"upgrade", "--cask", "firefox"}},
		{"uninstall", "firefox", true, "~/Applications", []string{"uninstall", "--cask", "firefox"}},
	} {
		got, err := changeArgs(tc.action, tc.name, tc.cask, tc.dir)
		if err != nil || !reflect.DeepEqual(got, tc.want) {
			t.Errorf("changeArgs(%s %s) = %v, %v", tc.action, tc.name, got, err)
		}
	}
	if _, err := changeArgs("untap", "jq", false, ""); err == nil {
		t.Error("untap was allowed")
	}
	if _, err := changeArgs("install", "--force", false, ""); err == nil {
		t.Error("a flag was allowed as a name")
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
