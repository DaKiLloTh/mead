package runningapps

import (
	"bytes"
	"context"
	"errors"
	"log"
	"slices"
	"strings"
	"testing"

	"mead/internal/brew"
)

type procs []string

func (p procs) Executables(context.Context) ([]string, error) { return p, nil }

type failingProcs struct{}

func (failingProcs) Executables(context.Context) ([]string, error) { return nil, errors.New("no ps") }

func cask(name string, apps ...string) brew.BrewPackage {
	return brew.BrewPackage{Name: name, IsCask: true, AppPaths: apps, QuitBundleIDs: []string{"id." + name}}
}

func noPlist(context.Context, string) string { return "" }

func TestParseCommKeepsFullPaths(t *testing.T) {
	out := "/sbin/launchd\n  /Applications/Firefox.app/Contents/MacOS/firefox  \n(kernel_task)\n-zsh\n\n"
	got := parseComm(out)
	want := []string{"/sbin/launchd", "/Applications/Firefox.app/Contents/MacOS/firefox"}
	if !slices.Equal(got, want) {
		t.Errorf("got %v", got)
	}
}

func TestFakeProcessesFromTheEnvironment(t *testing.T) {
	got := fakeProcesses(" /A.app/Contents/MacOS/a : :/B.app/Contents/MacOS/b")
	if !slices.Equal(got, []string{"/A.app/Contents/MacOS/a", "/B.app/Contents/MacOS/b"}) {
		t.Errorf("got %v", got)
	}
}

func TestPSAddsTheFakeProcessesUnderGoTest(t *testing.T) {
	t.Setenv(FakeEnv, "/Applications/Pretend.app/Contents/MacOS/Pretend")
	got, err := PS{}.Executables(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(got, "/Applications/Pretend.app/Contents/MacOS/Pretend") {
		t.Errorf("fake process missing from %d processes", len(got))
	}
}

func TestFindMatchesTheBundlePathNotTheName(t *testing.T) {
	f := Finder{
		Procs: procs{
			"/Applications/Firefox.app/Contents/MacOS/firefox",
			"/Applications/Firefox.app/Contents/Frameworks/Helper.app/Contents/MacOS/Helper",
			"/usr/local/bin/firefox-nightly",
			"/Applications/Zoom Meetings.app/Contents/MacOS/zoom",
		},
		BundleID: noPlist,
	}
	apps, err := f.Find(context.Background(), []brew.BrewPackage{
		cask("firefox", "/Applications/Firefox.app"),
		cask("notes", "/Applications/Notes.app"),
		cask("zoom", "/Applications/zoom.us.app"),
		cask("pkgonly"),
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(apps) != 1 || apps[0].Cask != "firefox" || apps[0].Name != "Firefox" || apps[0].Path != "/Applications/Firefox.app" || apps[0].BundleID != "id.firefox" {
		t.Errorf("apps = %+v", apps)
	}
}

func TestFindIsCaseInsensitiveAndLooksInTheCaskAppDir(t *testing.T) {
	f := Finder{
		Procs:    procs{"/applications/firefox.app/Contents/MacOS/firefox", "/Users/x/Apps/Notes.app/Contents/MacOS/Notes"},
		Dirs:     []string{"/Users/x/Apps"},
		BundleID: func(_ context.Context, p string) string { return "plist:" + p },
	}
	apps, _ := f.Find(context.Background(), []brew.BrewPackage{cask("firefox", "/Applications/Firefox.app"), cask("notes", "/Applications/Notes.app")})
	if len(apps) != 2 || apps[1].Path != "/Users/x/Apps/Notes.app" || apps[1].BundleID != "plist:/Users/x/Apps/Notes.app" {
		t.Errorf("apps = %+v", apps)
	}
}

func TestFindReportsAnAppOnce(t *testing.T) {
	f := Finder{Procs: procs{"/Applications/A.app/Contents/MacOS/a"}, Dirs: []string{"/Applications"}, BundleID: noPlist}
	apps, _ := f.Find(context.Background(), []brew.BrewPackage{cask("a", "/Applications/A.app", "/Applications/A.app")})
	if len(apps) != 1 {
		t.Errorf("apps = %+v", apps)
	}
}

func TestFindFailsWhenTheProcessListCannotBeRead(t *testing.T) {
	if _, err := (Finder{Procs: failingProcs{}}).Find(context.Background(), nil); err == nil {
		t.Error("want an error")
	}
}

type recorder struct{ asked []App }

func (r *recorder) Quit(_ context.Context, a App) error { r.asked = append(r.asked, a); return nil }

func TestDryRunAsksNothingAndSaysSo(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	var buf bytes.Buffer
	log.SetOutput(&buf)
	t.Cleanup(func() { log.SetOutput(nil) })
	real := &recorder{}
	if err := (Ask{Real: real}).Quit(context.Background(), App{Name: "Firefox"}); err != nil {
		t.Fatal(err)
	}
	if len(real.asked) != 0 || !strings.Contains(buf.String(), "would ask Firefox to quit") {
		t.Errorf("asked %v, log %q", real.asked, buf.String())
	}
}

func TestWithoutDryRunTheRealQuitterIsAsked(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "0")
	real := &recorder{}
	_ = Ask{Real: real}.Quit(context.Background(), App{Name: "Firefox"})
	if len(real.asked) != 1 {
		t.Errorf("asked %v", real.asked)
	}
}

func TestWithoutAndStillCompareByPath(t *testing.T) {
	a, b := App{Path: "/A.app"}, App{Path: "/B.app"}
	if got := Without([]App{a, b}, []App{a}); len(got) != 1 || got[0].Path != "/B.app" {
		t.Errorf("Without = %v", got)
	}
	if got := Still([]App{a, b}, []App{b}); len(got) != 1 || got[0].Path != "/B.app" {
		t.Errorf("Still = %v", got)
	}
	if got := Still(nil, nil); got == nil || len(got) != 0 {
		t.Errorf("Still of nothing = %#v", got)
	}
}

func TestMeadNeverListsOrQuitsItself(t *testing.T) {
	old := ownExecutable
	ownExecutable = func() (string, error) { return "/Applications/mead.app/Contents/MacOS/mead", nil }
	defer func() { ownExecutable = old }()
	procs := procs{"/Applications/mead.app/Contents/MacOS/mead", "/Applications/Other.app/Contents/MacOS/other"}
	casks := []brew.BrewPackage{
		{Name: "mead", FullName: "dakilloth/mead/mead", AppPaths: []string{"mead.app"}},
		{Name: "renamed", AppPaths: []string{"mead.app"}},
		{Name: "other", AppPaths: []string{"Other.app"}},
	}
	apps, err := Finder{Procs: procs, BundleID: func(context.Context, string) string { return "" }}.Find(context.Background(), casks)
	if err != nil || len(apps) != 1 || apps[0].Cask != "other" {
		t.Fatalf("apps = %+v, err %v", apps, err)
	}
	q := &recorder{}
	if err := (Ask{Real: q}).Quit(context.Background(), App{Cask: "x", Path: "/Applications/mead.app"}); err != nil || len(q.asked) != 0 {
		t.Errorf("asked itself to quit: %v %v", q.asked, err)
	}
}
