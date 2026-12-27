package app

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"mead/internal/brew"
	"mead/internal/discover"
	"mead/internal/store"
)

const (
	discFormula30 = `{"items":[{"number":1,"formula":"wget","count":"2,000"},{"number":2,"formula":"jq","count":"1,200"}]}`
	discFormula90 = `{"items":[{"number":1,"formula":"wget","count":"3,200"},{"number":2,"formula":"jq","count":"3,000"}]}`
	discCask30    = `{"items":[{"number":1,"cask":"firefox","count":"1,500"}]}`
	discCask90    = `{"items":[{"number":1,"cask":"firefox","count":"4,000"}]}`
)

func discoverApp(t *testing.T, online bool) *App {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !online {
			http.Error(w, "down", 503)
			return
		}
		switch r.URL.Path {
		case "/install-on-request/30d.json":
			w.Write([]byte(discFormula30))
		case "/install-on-request/90d.json":
			w.Write([]byte(discFormula90))
		case "/cask-install/30d.json":
			w.Write([]byte(discCask30))
		case "/cask-install/90d.json":
			w.Write([]byte(discCask90))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	old := enrichResults
	enrichResults = func(_ context.Context, rs []brew.SearchResult) {
		for i := range rs {
			rs[i].Desc = "desc " + rs[i].Name
		}
	}
	t.Cleanup(func() { enrichResults = old })
	return &App{store: store.NewInMemory(), discover: &discover.Client{HTTP: srv.Client(), BaseURL: srv.URL + "/"}}
}

func TestDiscoverPopularMergesAndEnriches(t *testing.T) {
	a := discoverApp(t, true)
	r, err := a.Discover("popular")
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Items) != 3 || r.Items[0].Name != "wget" || r.Items[1].Name != "firefox" || !r.Items[1].IsCask || r.Items[0].Installs != 2000 {
		t.Fatalf("got %+v", r.Items)
	}
	if r.Items[0].Desc != "desc wget" || r.Stale || r.FetchedAt == "" {
		t.Fatalf("got %+v", r)
	}
}

func TestDiscoverTrendingOrdersByGrowth(t *testing.T) {
	got := entriesToResults([]discover.Entry{{Name: "a", Growth: 10, Count: 9}, {Name: "b", IsCask: true, Growth: 50, Count: 1}}, true)
	if got[0].Name != "b" || !got[0].IsCask || got[0].Growth != 50 {
		t.Fatalf("got %+v", got)
	}
	a := discoverApp(t, true)
	r, err := a.Discover("trending")
	// wget 2000/30 vs 1200/60 = +233%, jq 1200/30 vs 1800/60 = +33%, firefox 1500/30 vs 2500/60 = +20%.
	if err != nil || len(r.Items) != 3 || r.Items[0].Name != "wget" || r.Items[0].Growth != 233 || r.Items[2].Name != "firefox" {
		t.Fatalf("got %+v %v", r, err)
	}
}

func TestDiscoverOfflineAndDisabled(t *testing.T) {
	a := discoverApp(t, false)
	if _, err := a.Discover("popular"); err == nil {
		t.Fatal("expected an error offline")
	}
	if _, err := a.SearchPopularity(); err == nil {
		t.Fatal("expected an error offline")
	}
	a = discoverApp(t, true)
	if err := a.SetDiscoverEnabled(false); err != nil || a.DiscoverEnabled() {
		t.Fatal("should be off")
	}
	if _, err := a.Discover("popular"); !errors.Is(err, discover.ErrDisabled) {
		t.Fatalf("got %v", err)
	}
	if _, err := a.SearchPopularity(); !errors.Is(err, discover.ErrDisabled) {
		t.Fatalf("got %v", err)
	}
	if err := a.SetDiscoverEnabled(true); err != nil || !a.DiscoverEnabled() {
		t.Fatal("should be on")
	}
}

func TestSearchPopularityKeys(t *testing.T) {
	a := discoverApp(t, true)
	m, err := a.SearchPopularity()
	if err != nil || m["formula:wget"] != 2000 || m["cask:firefox"] != 1500 {
		t.Fatalf("got %v %v", m, err)
	}
}
