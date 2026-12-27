package discover

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

const sample30 = `{"items":[{"number":1,"formula":"a","count":"2,000"},{"number":2,"formula":"b","count":"1,200"},{"number":3,"formula":"c","count":"10"}]}`
const sample90 = `{"items":[{"number":1,"formula":"a","count":"3,200"},{"number":2,"formula":"b","count":"3,600"},{"number":3,"formula":"c","count":"20"}]}`

func TestParseAnalytics(t *testing.T) {
	e, err := ParseAnalytics([]byte(sample30), false)
	if err != nil || len(e) != 3 || e[0].Count != 2000 || e[0].Name != "a" || e[0].IsCask {
		t.Fatalf("got %+v %v", e, err)
	}
	c, err := ParseAnalytics([]byte(`{"items":[{"number":1,"cask":"x","count":"5"},{"number":2,"cask":"","count":"4"},{"number":3,"cask":"y","count":"bad"}]}`), true)
	if err != nil || len(c) != 1 || c[0].Name != "x" || !c[0].IsCask {
		t.Fatalf("got %+v %v", c, err)
	}
	for _, bad := range []string{"", "{", `{"items":[]}`} {
		if _, err := ParseAnalytics([]byte(bad), false); err == nil {
			t.Errorf("expected error for %q", bad)
		}
	}
}

func TestTopSortsAndLimits(t *testing.T) {
	got := Top([]Entry{{Name: "a", Count: 1}, {Name: "b", Count: 3}, {Name: "c", Count: 2}}, 2)
	if len(got) != 2 || got[0].Name != "b" || got[1].Name != "c" {
		t.Fatalf("got %+v", got)
	}
}

func TestRising(t *testing.T) {
	e30, _ := ParseAnalytics([]byte(sample30), false)
	e90, _ := ParseAnalytics([]byte(sample90), false)
	got := Rising(e30, e90, 10)
	// a: 2000/30 vs 1200/60 = 3.33x -> +233%. b: 600/30 vs 1200/60 = flat, dropped. c: too small.
	if len(got) != 1 || got[0].Name != "a" || got[0].Growth != 233 {
		t.Fatalf("got %+v", got)
	}
	// No earlier installs: left out rather than guessed.
	if got := Rising(e30, e30, 10); len(got) != 0 {
		t.Fatalf("got %+v", got)
	}
	// A tiny earlier base would make any growth look enormous.
	tiny := []Entry{{Name: "a", Count: 2000}}
	if got := Rising(e30, []Entry{{Name: "a", Count: 2010}}, 10); len(got) != 0 {
		t.Fatalf("got %+v with %+v", got, tiny)
	}
}

func server(t *testing.T, hits *atomic.Int32, fail *atomic.Bool) *httptest.Server {
	t.Helper()
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if fail.Load() {
			http.Error(w, "down", 500)
			return
		}
		if r.URL.RawQuery != "" || r.Header.Get("Cookie") != "" {
			t.Errorf("unexpected query or cookie: %q", r.URL.String())
		}
		if filepath.Base(r.URL.Path) == "90d.json" {
			w.Write([]byte(sample90))
			return
		}
		w.Write([]byte(sample30))
	}))
	t.Cleanup(s.Close)
	return s
}

func TestCacheFreshStaleAndOffline(t *testing.T) {
	var hits atomic.Int32
	var fail atomic.Bool
	s := server(t, &hits, &fail)
	now := time.Now()
	c := &Client{HTTP: s.Client(), BaseURL: s.URL + "/", Dir: t.TempDir(), Now: func() time.Time { return now }}
	ctx := context.Background()

	r, err := c.Popular(ctx, false, 2)
	if err != nil || len(r.Entries) != 2 || r.Entries[0].Name != "a" || r.Stale {
		t.Fatalf("got %+v %v", r, err)
	}
	if _, err := c.Popular(ctx, false, 2); err != nil || hits.Load() != 1 {
		t.Fatalf("second call should use the cache, hits=%d err=%v", hits.Load(), err)
	}

	// A day later the file is refetched; if that fails the old copy is used.
	now = now.Add(CacheTTL + time.Hour)
	fail.Store(true)
	r, err = c.Popular(ctx, false, 2)
	if err != nil || !r.Stale || len(r.Entries) != 2 {
		t.Fatalf("expected stale fallback, got %+v %v", r, err)
	}

	// No cache and no network: an error.
	c2 := &Client{HTTP: s.Client(), BaseURL: s.URL + "/", Dir: t.TempDir()}
	if _, err := c2.Popular(ctx, false, 2); err == nil {
		t.Fatal("expected an error offline with an empty cache")
	}
	// A bad body is never cached.
	if entries, _ := os.ReadDir(c2.Dir); len(entries) != 0 {
		t.Fatalf("cache should be empty, got %v", entries)
	}
}

func TestTrendingAndCounts(t *testing.T) {
	var hits atomic.Int32
	var fail atomic.Bool
	s := server(t, &hits, &fail)
	c := &Client{HTTP: s.Client(), BaseURL: s.URL + "/", Dir: ""}
	r, err := c.Trending(context.Background(), false, 5)
	if err != nil || len(r.Entries) != 1 || r.Entries[0].Name != "a" {
		t.Fatalf("got %+v %v", r, err)
	}
	m, err := c.Counts(context.Background(), false)
	if err != nil || m["a"] != 2000 || m["b"] != 1200 {
		t.Fatalf("got %v %v", m, err)
	}
	fail.Store(true)
	if _, err := c.Trending(context.Background(), true, 5); err == nil {
		t.Fatal("expected error")
	}
	if _, err := c.Counts(context.Background(), true); err == nil {
		t.Fatal("expected error")
	}
}

func TestPathsUseCorrectAnalytics(t *testing.T) {
	a, b := paths(false)
	if a != "install-on-request/30d.json" || b != "install-on-request/90d.json" {
		t.Fatal(a, b)
	}
	a, b = paths(true)
	if a != "cask-install/30d.json" || b != "cask-install/90d.json" {
		t.Fatal(a, b)
	}
}

func TestParseDropsThirdPartyTaps(t *testing.T) {
	f, err := ParseAnalytics([]byte(`{"items":[{"number":1,"formula":"user/tap/evil","count":"9"},{"number":2,"formula":"jq","count":"8"}]}`), false)
	if err != nil || len(f) != 1 || f[0].Name != "jq" {
		t.Fatalf("got %+v %v", f, err)
	}
	c, err := ParseAnalytics([]byte(`{"items":[{"number":1,"cask":"projectbluefin/tap/bluefin-report","count":"9"},{"number":2,"cask":"firefox","count":"8"}]}`), true)
	if err != nil || len(c) != 1 || c[0].Name != "firefox" {
		t.Fatalf("got %+v %v", c, err)
	}
}

func TestTruncatedCacheIsReplacedByADownload(t *testing.T) {
	var hits atomic.Int32
	var fail atomic.Bool
	s := server(t, &hits, &fail)
	dir := t.TempDir()
	c := &Client{HTTP: s.Client(), BaseURL: s.URL + "/", Dir: dir, Now: time.Now}
	file := filepath.Join(dir, "install-on-request_30d.json")
	if err := os.WriteFile(file, []byte(`{"items": [{"number":1,`), 0o644); err != nil {
		t.Fatal(err)
	}
	r, err := c.Popular(context.Background(), false, 2)
	if err != nil || len(r.Entries) != 2 || r.Stale {
		t.Fatalf("got %+v %v", r, err)
	}
	if hits.Load() != 1 {
		t.Fatalf("expected one download, got %d", hits.Load())
	}
	b, _ := os.ReadFile(file)
	if _, err := ParseAnalytics(b, false); err != nil {
		t.Fatalf("cache should now hold a valid file: %v", err)
	}
}

func TestTruncatedCacheOfflineIsAnError(t *testing.T) {
	var hits atomic.Int32
	var fail atomic.Bool
	fail.Store(true)
	s := server(t, &hits, &fail)
	dir := t.TempDir()
	c := &Client{HTTP: s.Client(), BaseURL: s.URL + "/", Dir: dir, Now: time.Now}
	file := filepath.Join(dir, "install-on-request_30d.json")
	_ = os.WriteFile(file, []byte(`{"items": [`), 0o644)
	if _, err := c.Popular(context.Background(), false, 2); err == nil {
		t.Fatal("a corrupt cache must not be served")
	}
}

func TestFutureCacheTimeIsStale(t *testing.T) {
	var hits atomic.Int32
	var fail atomic.Bool
	s := server(t, &hits, &fail)
	dir := t.TempDir()
	c := &Client{HTTP: s.Client(), BaseURL: s.URL + "/", Dir: dir, Now: time.Now}
	if _, err := c.Popular(context.Background(), false, 2); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, "install-on-request_30d.json")
	future := time.Now().Add(30 * 24 * time.Hour)
	if err := os.Chtimes(file, future, future); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Popular(context.Background(), false, 2); err != nil {
		t.Fatal(err)
	}
	if hits.Load() != 2 {
		t.Fatalf("a cache dated in the future should be refetched, hits=%d", hits.Load())
	}
}

func TestWriteLeavesNoTempFiles(t *testing.T) {
	var hits atomic.Int32
	var fail atomic.Bool
	s := server(t, &hits, &fail)
	dir := t.TempDir()
	c := &Client{HTTP: s.Client(), BaseURL: s.URL + "/", Dir: dir, Now: time.Now}
	if _, err := c.Trending(context.Background(), false, 2); err != nil {
		t.Fatal(err)
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 2 {
		t.Fatalf("expected the two cache files only, got %v", entries)
	}
}
