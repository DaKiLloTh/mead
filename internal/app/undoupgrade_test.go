package app

import (
	"context"
	"errors"
	"testing"

	"mead/internal/store"
)

func fakeInstalled(t *testing.T, fn func(name string) (string, error)) {
	t.Helper()
	real := installedVersion
	installedVersion = func(_ context.Context, name string) (string, error) { return fn(name) }
	t.Cleanup(func() { installedVersion = real })
}

func lastEntry(t *testing.T, a *App) store.HistoryEntry {
	t.Helper()
	h := a.store.Snapshot().History
	if len(h) == 0 {
		t.Fatal("no history entry")
	}
	return h[len(h)-1]
}

func TestRecordUpgradeNotesVersions(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	fakeInstalled(t, func(string) (string, error) { return "2.0", nil })
	a.recordUpgrade("jq", "1.7")(true)
	if e := lastEntry(t, a); e.From != "1.7" || e.To != "2.0" || e.Action != "upgrade" || !e.Success {
		t.Errorf("entry = %+v", e)
	}
}

func TestRecordUpgradeLeavesVersionsOutWhenUnknown(t *testing.T) {
	cases := map[string]struct {
		from    string
		success bool
		now     func(string) (string, error)
	}{
		"failed":        {"1.7", false, func(string) (string, error) { return "2.0", nil }},
		"no before":     {"", true, func(string) (string, error) { return "2.0", nil }},
		"unchanged":     {"1.7", true, func(string) (string, error) { return "1.7", nil }},
		"brew failed":   {"1.7", true, func(string) (string, error) { return "", errors.New("boom") }},
		"not installed": {"1.7", true, func(string) (string, error) { return "", nil }},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			a := &App{store: store.NewInMemory()}
			fakeInstalled(t, c.now)
			a.recordUpgrade("jq", c.from)(c.success)
			if e := lastEntry(t, a); e.From != "" || e.To != "" || e.Success != c.success {
				t.Errorf("entry = %+v", e)
			}
		})
	}
}

func TestVersionBeforeIsBlankOnError(t *testing.T) {
	a := &App{}
	fakeInstalled(t, func(string) (string, error) { return "", errors.New("no brew") })
	if v := a.versionBefore("jq"); v != "" {
		t.Errorf("versionBefore = %q", v)
	}
	fakeInstalled(t, func(string) (string, error) { return "1.7", nil })
	if v := a.versionBefore("jq"); v != "1.7" {
		t.Errorf("versionBefore = %q", v)
	}
}
