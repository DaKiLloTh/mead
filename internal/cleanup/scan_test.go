package cleanup

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"mead/internal/brew"
)

// fixture builds a Cellar and a Caskroom in a temp folder.
type fixture struct {
	t      *testing.T
	prefix string
}

func newFixture(t *testing.T) *fixture { return &fixture{t: t, prefix: t.TempDir()} }

func (f *fixture) file(path string, size int, atime time.Time) string {
	f.t.Helper()
	full := filepath.Join(f.prefix, path)
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		f.t.Fatal(err)
	}
	if err := os.WriteFile(full, make([]byte, size), 0o755); err != nil {
		f.t.Fatal(err)
	}
	if err := os.Chtimes(full, atime, atime); err != nil {
		f.t.Fatal(err)
	}
	return full
}

func (f *fixture) source(pkgs []brew.BrewPackage, apps map[string]string, opened map[string]time.Time) Source {
	return Source{
		Installed: func(context.Context) ([]brew.BrewPackage, error) { return pkgs, nil },
		Services: func(context.Context) ([]brew.Service, error) {
			return []brew.Service{{Name: "postgresql@16", Running: true}}, nil
		},
		Prefix:  func(context.Context) (string, error) { return f.prefix, nil },
		AppPath: func(p *brew.BrewPackage) string { return apps[p.Name] },
		Opened: func(_ context.Context, app string) (time.Time, bool) {
			t, ok := opened[app]
			return t, ok
		},
	}
}

func TestScanFromFixtures(t *testing.T) {
	f := newFixture(t)
	installed := now.Add(-400 * day)
	idle := now.Add(-300 * day)
	f.file("Cellar/oldtool/1.0/bin/oldtool", 1000, idle)
	f.file("Cellar/oldtool/1.0/share/doc", 500, idle)
	f.file("Cellar/neverran/2.0/bin/neverran", 4000, installed.Add(time.Minute))
	f.file("Cellar/busy/1.0/bin/busy", 100, now.Add(-2*day))
	f.file("Cellar/libfoo/1.0/lib/libfoo.dylib", 9000, idle)
	f.file("Cellar/postgresql@16/16.1/bin/postgres", 7000, idle)
	f.file("Cellar/pinnedtool/1.0/bin/pinnedtool", 100, idle)
	f.file("Cellar/gone/1.0/bin/gone", 100, idle)
	f.file("Cellar/needed/1.0/bin/needed", 100, idle)
	f.file("Cellar/user/1.0/bin/user", 100, now)

	// Apps live outside the Homebrew prefix, as /Applications does.
	apps := t.TempDir()
	put := func(rel string, size int, at time.Time) {
		full := filepath.Join(apps, rel)
		_ = os.MkdirAll(filepath.Dir(full), 0o755)
		if err := os.WriteFile(full, make([]byte, size), 0o755); err != nil {
			t.Fatal(err)
		}
		_ = os.Chtimes(full, at, at)
	}
	put("Old.app/Contents/MacOS/Old", 2000, installed)
	put("Old.app/Contents/Resources/big", 50000, installed)
	f.file("Caskroom/old/1.0/.metadata", 10, installed)
	put("New.app/Contents/MacOS/New", 100, now.Add(-day))

	at := installed.Unix()
	pkgs := []brew.BrewPackage{
		{Name: "oldtool", InstalledAt: at, InstalledOnRequest: true},
		{Name: "neverran", InstalledAt: at, InstalledOnRequest: true},
		{Name: "busy", InstalledAt: at, InstalledOnRequest: true},
		{Name: "libfoo", InstalledAt: at, InstalledOnRequest: true},
		{Name: "postgresql@16", InstalledAt: at, InstalledOnRequest: true},
		{Name: "pinnedtool", InstalledAt: at, InstalledOnRequest: true, Pinned: true},
		{Name: "gone", InstalledAt: at, InstalledAsDependency: true},
		{Name: "needed", InstalledAt: at, InstalledOnRequest: true},
		{Name: "user", InstalledAt: at, InstalledOnRequest: true, Dependencies: []string{"needed"}},
		{Name: "old", IsCask: true, InstalledAt: at},
		{Name: "new", IsCask: true, InstalledAt: at},
	}
	src := f.source(pkgs,
		map[string]string{"old": filepath.Join(apps, "Old.app"), "new": filepath.Join(apps, "New.app")},
		map[string]time.Time{filepath.Join(apps, "Old.app"): now.Add(-380 * day), filepath.Join(apps, "New.app"): now.Add(-3 * day)})
	r, err := Scan(context.Background(), src, Options{Now: now, Kept: func(n string, _ bool) bool { return n == "neverran" }})
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]Suggestion{}
	for _, s := range r.Suggestions {
		got[s.Name] = s
	}
	for _, name := range []string{"oldtool", "gone", "old"} {
		if _, ok := got[name]; !ok {
			t.Errorf("%s not suggested: %+v", name, r.Suggestions)
		}
	}
	if len(got) != 3 {
		t.Errorf("suggested %d: %+v", len(got), r.Suggestions)
	}
	if got["oldtool"].Reason != ReasonUnused || got["oldtool"].SizeBytes != 1500 || got["oldtool"].LastUsedSource != SourceBinary {
		t.Errorf("oldtool = %+v", got["oldtool"])
	}
	if got["gone"].Reason != ReasonOrphan {
		t.Errorf("gone = %+v", got["gone"])
	}
	if got["old"].Reason != ReasonNotOpened || got["old"].LastUsedSource != SourceSpotlight {
		t.Errorf("old = %+v", got["old"])
	}
	// Caskroom folder plus the app, which sits outside the prefix' Caskroom.
	if got["old"].SizeBytes != 10+2000+50000 {
		t.Errorf("old size = %d", got["old"].SizeBytes)
	}
	why := map[string]string{}
	for _, e := range r.Excluded {
		why[e.Name] = e.Reason
	}
	if why["neverran"] != ExcludedBrewfile || why["postgresql@16"] != ExcludedService || why["pinnedtool"] != ExcludedPinned || why["needed"] != ExcludedNeeded {
		t.Errorf("excluded = %v", why)
	}
	if r.Checked != len(pkgs) || r.NoEvidence != 1 || !r.Spotlight {
		t.Errorf("report = %+v", r)
	}
	if want := int64(1500 + 100 + 52010); r.TotalBytes != want || r.TotalHuman == "" {
		t.Errorf("total = %d %s, want %d", r.TotalBytes, r.TotalHuman, want)
	}
}

func TestScanErrorsAndFavorites(t *testing.T) {
	f := newFixture(t)
	src := f.source(nil, nil, nil)
	src.Installed = func(context.Context) ([]brew.BrewPackage, error) { return nil, errors.New("no brew") }
	if _, err := Scan(context.Background(), src, Options{}); err == nil {
		t.Error("expected an error")
	}
	src = f.source(nil, nil, nil)
	src.Prefix = func(context.Context) (string, error) { return "", errors.New("no prefix") }
	if _, err := Scan(context.Background(), src, Options{}); err == nil {
		t.Error("expected an error")
	}
	// A services list that fails is not fatal.
	f.file("Cellar/t/1/bin/t", 1, now.Add(-300*day))
	src = f.source([]brew.BrewPackage{{Name: "t", InstalledOnRequest: true, InstalledAt: now.Add(-400 * day).Unix()}}, nil, nil)
	src.Services = func(context.Context) ([]brew.Service, error) { return nil, errors.New("x") }
	r, err := Scan(context.Background(), src, Options{Now: now, Favorite: func(string, bool) bool { return true }})
	if err != nil || len(r.Suggestions) != 0 || len(r.Excluded) != 1 || r.Excluded[0].Reason != ExcludedFavorite {
		t.Errorf("report = %+v, %v", r, err)
	}
	if r.Spotlight {
		t.Error("spotlight with no apps")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := Scan(ctx, src, Options{}); err == nil {
		t.Error("cancelled scan returned a report")
	}
}

func TestFormulaEvidenceIgnoresLinksAndLibraries(t *testing.T) {
	f := newFixture(t)
	f.file("Cellar/lib/1/lib/x.dylib", 1, now)
	if ok, _ := formulaEvidence(f.prefix, "lib"); ok {
		t.Error("a library has no programs")
	}
	if ok, _ := formulaEvidence(f.prefix, "missing"); ok {
		t.Error("a missing formula has no programs")
	}
	dir := filepath.Join(f.prefix, "Cellar/lnk/1/bin")
	_ = os.MkdirAll(dir, 0o755)
	_ = os.Symlink("/bin/ls", filepath.Join(dir, "ls"))
	if ok, _ := formulaEvidence(f.prefix, "lnk"); ok {
		t.Error("a link is not this package's program")
	}
}

func TestNeededBy(t *testing.T) {
	got := neededBy([]brew.BrewPackage{{Name: "a", Dependencies: []string{"b", "b", "a"}}, {Name: "c", Dependencies: []string{"b"}}})
	if len(got["b"]) != 2 || len(got["a"]) != 0 {
		t.Errorf("neededBy = %v", got)
	}
}

func TestRealSourceIsComplete(t *testing.T) {
	s := RealSource()
	if s.Installed == nil || s.Services == nil || s.Prefix == nil || s.AppPath == nil || s.Opened == nil {
		t.Errorf("%+v", s)
	}
	if _, ok := spotlightOpened(context.Background(), "/definitely/not/an/app.app"); ok {
		t.Error("a missing app has no last-opened date")
	}
}
