package app

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/cleanup"
	"mead/internal/store"
)

// CleanupSuggestions goes through the App with a fake Homebrew: a Cellar in a
// temp folder, a kept Brewfile and a favorite. Nothing is removed.
func TestCleanupSuggestionsHonoursBrewfileAndFavorites(t *testing.T) {
	prefix := t.TempDir()
	old := time.Now().Add(-300 * 24 * time.Hour)
	for _, name := range []string{"stale", "inbrewfile", "starred"} {
		p := filepath.Join(prefix, "Cellar", name, "1.0", "bin", name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0o755); err != nil {
			t.Fatal(err)
		}
		_ = os.Chtimes(p, old, old)
	}
	brewfile := filepath.Join(t.TempDir(), "Brewfile")
	if err := os.WriteFile(brewfile, []byte("brew \"inbrewfile\"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	st := store.NewInMemory()
	if err := st.SetBrewfilePath(brewfile); err != nil {
		t.Fatal(err)
	}
	_ = st.ToggleFavorite(store.PkgKey("starred", false))

	at := time.Now().Add(-400 * 24 * time.Hour).Unix()
	pkgs := []brew.BrewPackage{
		{Name: "stale", InstalledAt: at, InstalledOnRequest: true},
		{Name: "inbrewfile", InstalledAt: at, InstalledOnRequest: true},
		{Name: "starred", InstalledAt: at, InstalledOnRequest: true},
	}
	a := &App{ctx: context.Background(), store: st, cleanupSource: func() cleanup.Source {
		return cleanup.Source{
			Installed: func(context.Context) ([]brew.BrewPackage, error) { return pkgs, nil },
			Prefix:    func(context.Context) (string, error) { return prefix, nil },
		}
	}}
	r, err := a.CleanupSuggestions()
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Suggestions) != 1 || r.Suggestions[0].Name != "stale" || r.Suggestions[0].Reason != cleanup.ReasonUnused {
		t.Fatalf("suggestions = %+v", r.Suggestions)
	}
	got := map[string]string{}
	for _, e := range r.Excluded {
		got[e.Name] = e.Reason
	}
	if got["inbrewfile"] != cleanup.ExcludedBrewfile || got["starred"] != cleanup.ExcludedFavorite {
		t.Errorf("excluded = %v", got)
	}
}
