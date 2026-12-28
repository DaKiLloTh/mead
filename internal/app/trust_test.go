package app

import (
	"context"
	"errors"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/store"
)

func trustApp(list brew.TrustList, err error) (*App, *fakeJobs) {
	f := &fakeJobs{}
	return &App{
		store:     store.NewInMemory(),
		runner:    f,
		ctx:       context.Background(),
		trustList: func(context.Context) (brew.TrustList, error) { return list, err },
	}, f
}

func TestListTrustDatesWhatMeadTrusted(t *testing.T) {
	list, err := brew.ParseTrust(`{"taps":["hashicorp/tap","acme/tools"],"formulae":["hashicorp/tap/terraform","acme/tools/hello"],"casks":["acme/tools/hello"],"commands":[]}`)
	if err != nil {
		t.Fatal(err)
	}
	a, _ := trustApp(list, nil)
	add := func(time, action, name string, cask bool) {
		a.store.AppendHistory(store.HistoryEntry{Time: time, Action: action, Name: name, IsCask: cask, Success: true})
	}
	add("2026-12-01T10:00:00Z", "trust", "hashicorp/tap", false)
	add("2026-12-02T10:00:00Z", "trust", "hashicorp/tap/terraform", false)
	add("2026-12-03T10:00:00Z", "trust", "acme/tools/hello", true)
	// A failed trust and an unrelated action leave no date.
	a.store.AppendHistory(store.HistoryEntry{Time: "2026-12-04T10:00:00Z", Action: "trust", Name: "acme/tools/hello", Success: false})
	add("2026-12-05T10:00:00Z", "install", "acme/tools/hello", false)

	got, err := a.ListTrust()
	if err != nil {
		t.Fatal(err)
	}
	at := map[string]string{}
	for _, e := range got.Entries {
		at[string(e.Kind)+":"+e.Name] = e.TrustedAt
	}
	want := map[string]string{
		"tap:acme/tools":                  "",
		"tap:hashicorp/tap":               "2026-12-01T10:00:00Z",
		"formula:acme/tools/hello":        "",
		"formula:hashicorp/tap/terraform": "2026-12-02T10:00:00Z",
		"cask:acme/tools/hello":           "2026-12-03T10:00:00Z",
	}
	for k, v := range want {
		if at[k] != v {
			t.Errorf("%s trusted at %q, want %q", k, at[k], v)
		}
	}
}

func TestTrustedAtForgetsWhatWasUntrusted(t *testing.T) {
	ok := func(at, action, name string) store.HistoryEntry {
		return store.HistoryEntry{Time: at, Action: action, Name: name, Success: true}
	}
	history := []store.HistoryEntry{
		ok("t1", "trust", "A/B/c"),
		ok("t2", "untrust", "a/b/c"),
		ok("t3", "trust", "x/y/z"),
		ok("t4", "untrust", "x/y"), // untrusting a tap drops what was trusted inside it
		ok("t5", "trust", "p/q/r"),
		ok("t6", "untrust", "p/q/r"),
		ok("t7", "trust", "p/q/r"),
	}
	cases := map[string]string{"a/b/c": "", "x/y/z": "", "p/q/r": "t7"}
	for name, want := range cases {
		e := brew.TrustEntry{Kind: brew.TrustFormula, Name: name, Tap: name[:strings.LastIndex(name, "/")]}
		if got := trustedAt(history, e); got != want {
			t.Errorf("trustedAt(%s) = %q, want %q", name, got, want)
		}
	}
	// A tap's own untrust doesn't touch a different tap.
	tap := brew.TrustEntry{Kind: brew.TrustTap, Name: "x/other", Tap: "x/other"}
	if got := trustedAt([]store.HistoryEntry{ok("t1", "trust", "x/other"), ok("t2", "untrust", "x/y")}, tap); got != "t1" {
		t.Errorf("trustedAt(tap) = %q, want t1", got)
	}
}

func TestListTrustReportsBrewError(t *testing.T) {
	a, _ := trustApp(brew.TrustList{}, errors.New("trust.json is insecure"))
	if _, err := a.ListTrust(); err == nil || !strings.Contains(err.Error(), "insecure") {
		t.Errorf("err = %v", err)
	}
}

func TestTrustAddRunsBrewTrustAndNotesIt(t *testing.T) {
	a, f := trustApp(brew.TrustList{}, nil)
	a.TrustAdd("formula", "hashicorp/tap/terraform")
	a.TrustAdd("cask", "acme/tools/app")
	a.TrustAdd("command", "acme/tools/hello")
	a.TrustAdd("tap", "acme/tools")
	want := []string{
		"trust --formula hashicorp/tap/terraform",
		"trust --cask acme/tools/app",
		"trust --command acme/tools/hello",
		"trust --tap acme/tools",
	}
	for i, w := range want {
		if got := strings.Join(f.args[i], " "); got != w {
			t.Errorf("call %d ran %q, want %q", i, got, w)
		}
	}
	if f.titles[0] != "Trust formula hashicorp/tap/terraform" {
		t.Errorf("title = %q", f.titles[0])
	}
	f.onDone(true)
	h := a.store.Snapshot().History
	if len(h) != 1 || h[0].Action != "trust" || h[0].Name != "acme/tools" || !h[0].Success {
		t.Errorf("history = %+v", h)
	}
}

func TestTrustRemoveRunsBrewUntrust(t *testing.T) {
	a, f := trustApp(brew.TrustList{}, nil)
	a.TrustRemove("cask", "acme/tools/app")
	if got := strings.Join(f.args[0], " "); got != "untrust --cask acme/tools/app" {
		t.Errorf("ran %q", got)
	}
	f.onDone(true)
	h := a.store.Snapshot().History
	if len(h) != 1 || h[0].Action != "untrust" || !h[0].IsCask {
		t.Errorf("history = %+v", h)
	}
}

func TestTrustChangeRefusesWhatLooksLikeAFlag(t *testing.T) {
	a, f := trustApp(brew.TrustList{}, nil)
	a.TrustAdd("formula", "--all")
	a.TrustAdd("formula", "terraform")
	a.TrustRemove("everything", "a/b")
	if len(f.args) != 0 {
		t.Errorf("ran brew with %v", f.args)
	}
	if len(f.failures) != 3 {
		t.Errorf("failures = %v", f.failures)
	}
}

func TestTrustRemoveAcceptsATapTrustedByWebAddress(t *testing.T) {
	a, f := trustApp(brew.TrustList{}, nil)
	for _, name := range []string{"https://github.com/foo/bar", "git@github.com:foo/bar.git", "ssh://git@host/foo/bar"} {
		a.TrustRemove("tap", name)
		a.TapUntrust(name)
	}
	if len(f.failures) != 0 || len(f.args) != 6 {
		t.Fatalf("args %v failures %v", f.args, f.failures)
	}
	if got := strings.Join(f.args[0], " "); got != "untrust --tap https://github.com/foo/bar" {
		t.Errorf("ran %q", got)
	}
	if len(f.args[0]) != 3 {
		t.Errorf("the address must be one argument: %v", f.args[0])
	}
}

func TestTrustRemoveRefusesAnAddressWithShellMetacharacters(t *testing.T) {
	a, f := trustApp(brew.TrustList{}, nil)
	for _, name := range []string{"https://host/a;rm", "https://host/$(id)", "https://host/a b", "-https://host/a"} {
		a.TrustRemove("tap", name)
		a.TapUntrust(name)
	}
	if len(f.args) != 0 || len(f.failures) != 8 {
		t.Errorf("args %v failures %v", f.args, f.failures)
	}
}
