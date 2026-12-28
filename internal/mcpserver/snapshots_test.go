package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/snapshots"
)

func TestSnapshotRefsSayWhatHappened(t *testing.T) {
	got := snapshotRefs([]snapshots.Info{
		{ID: "20261220-090000", Taken: time.Date(2026, 12, 20, 9, 0, 0, 0, time.UTC), Reason: snapshots.ReasonUpgradeAll, Counts: snapshots.Counts{Formulae: 3, Casks: 2, Taps: 1, Mas: 1, Vscode: 4}, Change: snapshots.Change{Added: 2, Updated: 1}},
		{ID: "20261219-090000", Reason: "odd"},
	})
	if len(got) != 2 || got[0].Taken != "2026-12-20T09:00:00Z" || got[0].Reason != "saved by mead before Upgrade all" ||
		got[0].Changes != "2 added, 1 updated since the one before" || got[0].Vscode != 4 || got[1].Reason != "odd" {
		t.Errorf("refs = %+v", got)
	}
	if snapshotRefs(nil) == nil {
		t.Error("an empty list is nil, not []")
	}
}

func TestSnapshotAnswerCapsLongLists(t *testing.T) {
	var d snapshots.Diff
	for i := 0; i < maxSnapshotRows+5; i++ {
		d.Added = append(d.Added, snapshots.Item{Kind: "brew", Name: fmt.Sprint("p", i)})
	}
	d.Removed = []snapshots.Item{{Kind: "cask", Name: "x"}}
	a := snapshotAnswer(d)
	if len(a.Added) != maxSnapshotRows || len(a.Removed) != 1 || !a.Truncated {
		t.Errorf("answer = %d added, %d removed, truncated %v", len(a.Added), len(a.Removed), a.Truncated)
	}
	if b := snapshotAnswer(snapshots.Diff{}); b.Truncated {
		t.Error("a short answer says it is truncated")
	}
}

func TestCleanSnapshotID(t *testing.T) {
	for in, want := range map[string]string{"": "", " latest ": "", "LATEST": "", "20261220-090000": "20261220-090000", "20261220-090000-2": "20261220-090000-2"} {
		if got, err := cleanSnapshotID(in); err != nil || got != want {
			t.Errorf("%q = %q, %v", in, got, err)
		}
	}
	for _, bad := range []string{"../x", "2026", "20261220-090000/../x", "a b"} {
		if _, err := cleanSnapshotID(bad); err == nil {
			t.Errorf("%q was accepted", bad)
		}
	}
}

func TestRealListsSnapshotsFromTheFolder(t *testing.T) {
	dir := t.TempDir()
	r := &Real{SnapshotDir: dir}
	if got, err := r.Snapshots(context.Background()); err != nil || len(got) != 0 {
		t.Errorf("empty = %+v, %v", got, err)
	}
	if _, err := r.DiffSnapshot(context.Background(), ""); err == nil || !strings.Contains(err.Error(), "no snapshots yet") {
		t.Errorf("no snapshots: %v", err)
	}
	if _, err := snapshots.Take(dir, snapshots.Input{Brewfile: "brew \"git\"\n", Reason: snapshots.ReasonManual, Now: time.Now()}, 5); err != nil {
		t.Fatal(err)
	}
	got, err := r.Snapshots(context.Background())
	if err != nil || len(got) != 1 || got[0].Formulae != 1 {
		t.Errorf("list = %+v, %v", got, err)
	}
	if _, err := r.DiffSnapshot(context.Background(), "20200101-000000"); err == nil {
		t.Error("a missing snapshot was diffed")
	}
	if p := (&Real{}).snapshotDir(); !strings.HasSuffix(p, "mead/snapshots") {
		t.Errorf("default dir = %q", p)
	}
}

func TestRealDiffsTheNewestSnapshotAgainstNow(t *testing.T) {
	dir := t.TempDir()
	then := []brew.BrewPackage{{Name: "git", Installed: true, InstalledVersion: "2.50"}}
	if _, err := snapshots.Take(dir, snapshots.Input{Brewfile: "tap \"a/b\"\nbrew \"git\"\nvscode \"golang.go\"\n", Pkgs: then, Now: time.Now().Add(-time.Hour)}, 5); err != nil {
		t.Fatal(err)
	}
	r := &Real{
		SnapshotDir:  dir,
		DumpBrewfile: func(context.Context) (string, error) { return "brew \"git\"\nbrew \"jq\"\n", nil },
		ListPackages: func(context.Context) ([]brew.BrewPackage, error) {
			return []brew.BrewPackage{{Name: "git", Installed: true, InstalledVersion: "2.51"}}, nil
		},
	}
	a, err := r.DiffSnapshot(context.Background(), "")
	if err != nil {
		t.Fatal(err)
	}
	if len(a.Added) != 1 || a.Added[0].Name != "jq" || len(a.Removed) != 1 || len(a.Updated) != 1 || a.Updated[0].To != "2.51" {
		t.Errorf("answer = %+v", a)
	}
	r.DumpBrewfile = func(context.Context) (string, error) { return "", errors.New("no brew") }
	if _, err := r.DiffSnapshot(context.Background(), ""); err == nil {
		t.Error("a failed dump worked")
	}
	r.DumpBrewfile = func(context.Context) (string, error) { return "", nil }
	r.ListPackages = func(context.Context) ([]brew.BrewPackage, error) { return nil, errors.New("no list") }
	if _, err := r.DiffSnapshot(context.Background(), ""); err == nil {
		t.Error("a failed list worked")
	}
}

func TestPermissionsTreatSnapshotsAsPlainReadTools(t *testing.T) {
	p := DefaultPermissions()
	for _, tool := range []string{ListSnapshots, DiffSnapshot} {
		if !p.Allows(tool) {
			t.Errorf("%s is off by default", tool)
		}
	}
	for _, tool := range ChangeTools {
		if strings.Contains(tool, "snapshot") || strings.Contains(tool, "restore") {
			t.Errorf("%s is a change tool: restoring is never an assistant tool", tool)
		}
	}
}
