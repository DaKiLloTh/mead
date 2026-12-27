package mcpserver

import (
	"reflect"
	"strings"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
	"mead/internal/store"
)

func TestPlanFrom(t *testing.T) {
	soon := time.Now().Add(time.Hour).Format(time.RFC3339)
	data := store.UserData{Snoozed: map[string]string{"formula:node": soon}}
	skipped := leftOut([]brew.OutdatedPackage{{Name: "node"}, {Name: "jq", Pinned: true}, {Name: "curl"}, {Name: "firefox", IsCask: true}, {Name: "git", HeldDays: 2}}, data)
	if want := []LeftOut{{Name: "node", Reason: reasonSnoozed}, {Name: "jq", Reason: reasonPinned}, {Name: "git", Reason: reasonHeld}}; !reflect.DeepEqual(skipped, want) {
		t.Errorf("left out %+v", skipped)
	}
	got := planFrom(brew.UpgradePlan{
		Packages: []brew.PlannedUpgrade{{Name: "wget", From: "1", To: "2"}, {Name: "someone/tap/curl", From: "8.0", To: "8.1", Size: "2MB"}},
		Needed:   []brew.PlannedUpgrade{{Name: "openssl@3", To: "3.6"}},
		Download: "2MB",
	}, skipped, map[string][]string{"curl": {"CVE-2 (high)"}})
	if got.Upgrades[0].Name != "someone/tap/curl" || len(got.Upgrades[0].Advisories) != 1 || got.Upgrades[1].Name != "wget" {
		t.Errorf("vulnerable ones aren't first: %+v", got.Upgrades)
	}
	if len(got.AlsoChanges) != 1 || got.Download != "2MB" || len(got.LeftOut) != 3 || got.BrewSaid != "" {
		t.Errorf("got %+v", got)
	}
	if raw := planFrom(brew.UpgradePlan{Raw: "something brew said"}, nil, nil); raw.BrewSaid != "something brew said" || raw.Upgrades == nil {
		t.Errorf("unreadable plan = %+v", raw)
	}
}

func TestAppChecks(t *testing.T) {
	got := installedAppCheck("firefox", &security.SecurityInfo{Signed: true, Authority: "Developer ID Application: Mozilla", TeamID: "43AQ", GatekeeperOK: true, Assessment: "accepted\nsource=Notarized Developer ID"})
	if !got.Installed || !got.Notarized || got.SignedBy != "Developer ID Application: Mozilla" || !got.GatekeeperAccepts {
		t.Errorf("installed = %+v", got)
	}
	got = downloadedAppCheck("thing", &security.PreInstallSecurityInfo{Signed: true, DownloadSizeHuman: "90MB", GatekeeperOK: false, Assessment: "rejected"})
	if got.Installed || got.Notarized || got.Download != "90MB" || got.GatekeeperAccepts || got.CouldntCheck != "" {
		t.Errorf("downloaded = %+v", got)
	}
	for note, want := range map[string]string{"a .tar.xz": "a .tar.xz", "": "couldn't find an app"} {
		if got := downloadedAppCheck("x", &security.PreInstallSecurityInfo{Unsupported: true, Note: note}); !strings.Contains(got.CouldntCheck, want) {
			t.Errorf("unsupported %q = %+v", note, got)
		}
	}
}

func TestWhyInstalled(t *testing.T) {
	data := store.UserData{Notes: map[string]string{"formula:libpng": "for gimp"}}
	got := whyInstalled(&brew.BrewPackage{Name: "libpng", Installed: true, InstalledAsDependency: true, Dependencies: []string{"zlib"}}, []string{"cairo", "gd"}, data)
	if got.AskedFor || len(got.NeededBy) != 2 || got.Note != "for gimp" || got.Dependencies[0] != "zlib" {
		t.Errorf("got %+v", got)
	}
	if !whyInstalled(&brew.BrewPackage{Name: "firefox", IsCask: true}, nil, data).AskedFor {
		t.Error("a cask is always asked for")
	}
}

func TestDiskUsageAndLeftovers(t *testing.T) {
	d := diskUsage([]brew.PackageSize{{Name: "llvm", SizeHuman: "1.8 GB"}}, &brew.CacheInfo{SizeHuman: "3 GB"}, "208.1MB")
	if len(d.Largest) != 1 || d.Largest[0].Size != "1.8 GB" || d.DownloadCache != "3 GB" || d.CleanupWouldFree != "208.1MB" {
		t.Errorf("disk = %+v", d)
	}
	if d := diskUsage(nil, nil, ""); d.Largest == nil || d.DownloadCache != "" {
		t.Errorf("empty disk = %+v", d)
	}
	got := leftovers([]security.LeftoverItem{{Name: "OldApp", Kind: security.LeftoverCaches, SizeHuman: "4 MB", Path: "/Users/x/Library/Caches/OldApp"}})
	if want := []Leftover{{Name: "OldApp", Kind: "caches", Size: "4 MB", Path: "/Users/x/Library/Caches/OldApp"}}; !reflect.DeepEqual(got, want) {
		t.Errorf("leftovers = %+v", got)
	}
}

func TestExplainTools(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	for tool, tc := range map[string]struct {
		args map[string]any
		want string
	}{
		"plan_upgrade":        {nil, "CVE-2"},
		"check_app_signature": {map[string]any{"name": "firefox"}, `"notarized": true`},
		"why_installed":       {map[string]any{"name": "libpng"}, "ffmpeg"},
		"disk_usage":          {nil, "1.2GB"},
		"list_leftovers":      {nil, "OldApp"},
		"cleanup_suggestions": {nil, "oldtool"},
	} {
		if got, isErr := call(t, c, tool, tc.args); isErr || !strings.Contains(got, tc.want) {
			t.Errorf("%s = %s, %v", tool, got, isErr)
		}
	}
	f.perms.OtherTaps = false
	for _, tool := range []string{"check_app_signature", "why_installed"} {
		if got, isErr := call(t, c, tool, map[string]any{"name": "someone/tap/x"}); !isErr || !strings.Contains(got, "tap") {
			t.Errorf("%s with a tap: %s, %v", tool, got, isErr)
		}
	}
	got, isErr := call(t, c, "upgrade", map[string]any{"packages": []map[string]any{{"name": "curl"}, {"name": "wget"}}})
	if isErr || f.last.Action != "upgrade" || len(f.last.List()) != 2 {
		t.Errorf("upgrading a list: %s, %v, %+v", got, isErr, f.last)
	}
}
