// Package discover reads Homebrew's public install analytics from
// formulae.brew.sh to show which packages are popular or rising. It is the
// only part of mead that makes its own HTTP requests, so everything it
// fetches is listed here:
//
//	GET https://formulae.brew.sh/api/analytics/install-on-request/30d.json
//	GET https://formulae.brew.sh/api/analytics/install-on-request/90d.json
//	GET https://formulae.brew.sh/api/analytics/cask-install/30d.json
//	GET https://formulae.brew.sh/api/analytics/cask-install/90d.json
//
// They are plain GETs with no query string, cookies or body, so nothing about
// the user or their packages is sent. Each response is cached on disk for a
// day, and a stale copy is used when the network is down.
package discover

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

// BaseURL is where the analytics files live.
const BaseURL = "https://formulae.brew.sh/api/analytics/"

// CacheTTL is how long a downloaded file is used before fetching again.
const CacheTTL = 24 * time.Hour

// maxBody caps a response (the largest real file is about 3 MB).
const maxBody = 16 << 20

// Trending ignores packages with only a handful of installs in either period:
// minTrendingCount in the last 30 days and minTrendingBefore in the 60 days
// before, because a tiny base makes any change look huge.
const (
	minTrendingCount  = 1000
	minTrendingBefore = 1000
)

// ErrDisabled is returned when the user has turned Discover's downloads off.
var ErrDisabled = errors.New("discover downloads are turned off in Settings")

// Entry is one package in an analytics list.
type Entry struct {
	Name   string `json:"name"`
	IsCask bool   `json:"isCask"`
	Count  int    `json:"count"`
	Rank   int    `json:"rank"`
	// Growth is how much faster the package is being installed in the last
	// 30 days than in the 60 days before, as a percentage. Only set by Trending.
	Growth int `json:"growth"`
}

// Result is a list plus how fresh it is.
type Result struct {
	Entries []Entry
	// Stale is true when the network failed and an old cached copy was used.
	Stale bool
	// FetchedAt is when the oldest file behind this result was downloaded.
	FetchedAt time.Time
}

// Client downloads and caches the analytics files.
type Client struct {
	HTTP    *http.Client
	BaseURL string
	// Dir is where cached files go (created on demand). Empty disables caching.
	Dir string
	Now func() time.Time
}

// NewClient returns a Client that caches under the user's cache directory.
func NewClient() *Client {
	dir := ""
	if base, err := os.UserCacheDir(); err == nil {
		dir = filepath.Join(base, "mead", "discover")
	}
	return &Client{HTTP: &http.Client{Timeout: 20 * time.Second}, BaseURL: BaseURL, Dir: dir}
}

func (c *Client) now() time.Time {
	if c.Now != nil {
		return c.Now()
	}
	return time.Now()
}

// get returns the body of one analytics file, from the cache when it is fresh.
func (c *Client) get(ctx context.Context, path string) (body []byte, fetched time.Time, stale bool, err error) {
	file := ""
	if c.Dir != "" {
		file = filepath.Join(c.Dir, strings.ReplaceAll(path, "/", "_"))
	}
	var cached []byte
	var cachedAt time.Time
	if file != "" {
		if info, statErr := os.Stat(file); statErr == nil {
			// A truncated or unparsable file is dropped, never trusted.
			if b, readErr := os.ReadFile(file); readErr == nil {
				if _, parseErr := ParseAnalytics(b, false); parseErr != nil {
					_ = os.Remove(file)
				} else {
					cached, cachedAt = b, info.ModTime()
					// A modification time well in the future (the clock moved) is stale.
					if age := c.now().Sub(cachedAt); age >= -time.Minute && age < CacheTTL {
						return cached, cachedAt, false, nil
					}
				}
			}
		}
	}
	fresh, fetchErr := c.download(ctx, c.BaseURL+path)
	if fetchErr != nil {
		if cached != nil {
			return cached, cachedAt, true, nil
		}
		return nil, time.Time{}, false, fetchErr
	}
	if file != "" {
		if mkErr := os.MkdirAll(c.Dir, 0o755); mkErr == nil {
			writeAtomic(file, fresh)
		}
	}
	return fresh, c.now(), false, nil
}

// writeAtomic writes through a temp file and a rename, so a crash or a
// second writer never leaves a half-written cache file.
func writeAtomic(file string, data []byte) {
	tmp, err := os.CreateTemp(filepath.Dir(file), ".tmp-*")
	if err != nil {
		return
	}
	_, werr := tmp.Write(data)
	cerr := tmp.Close()
	if werr != nil || cerr != nil || os.Rename(tmp.Name(), file) != nil {
		_ = os.Remove(tmp.Name())
		return
	}
	_ = os.Chmod(file, 0o644)
}

func (c *Client) download(ctx context.Context, url string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "mead")
	req.Header.Set("Accept", "application/json")
	httpClient := c.HTTP
	if httpClient == nil {
		httpClient = http.DefaultClient
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("formulae.brew.sh returned %s", resp.Status)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBody))
	if err != nil {
		return nil, err
	}
	// Validate before it can be cached.
	if _, err := ParseAnalytics(body, false); err != nil {
		return nil, err
	}
	return body, nil
}

type rawAnalytics struct {
	Items []struct {
		Number  int    `json:"number"`
		Formula string `json:"formula"`
		Cask    string `json:"cask"`
		Count   string `json:"count"`
	} `json:"items"`
}

// ParseAnalytics decodes one analytics file. isCask says which kind of name
// the file lists.
func ParseAnalytics(body []byte, isCask bool) ([]Entry, error) {
	var raw rawAnalytics
	if err := json.Unmarshal(body, &raw); err != nil {
		return nil, fmt.Errorf("unreadable analytics: %w", err)
	}
	if len(raw.Items) == 0 {
		return nil, errors.New("analytics file has no items")
	}
	out := make([]Entry, 0, len(raw.Items))
	for _, it := range raw.Items {
		name := it.Formula
		if isCask {
			name = it.Cask
		}
		// A name with a slash is from a third-party tap. Installing it would
		// make Homebrew add that tap and run its code, so only homebrew/core
		// and homebrew/cask packages are ever listed.
		if name == "" || strings.Contains(name, "/") {
			continue
		}
		n, err := strconv.Atoi(strings.ReplaceAll(it.Count, ",", ""))
		if err != nil {
			continue
		}
		out = append(out, Entry{Name: name, IsCask: isCask, Count: n, Rank: it.Number})
	}
	return out, nil
}

func paths(isCask bool) (d30, d90 string) {
	if isCask {
		return "cask-install/30d.json", "cask-install/90d.json"
	}
	return "install-on-request/30d.json", "install-on-request/90d.json"
}

// Popular returns the most installed packages of one kind over the last 30
// days. Formulae are counted by installs someone asked for, so dependencies
// such as ca-certificates don't crowd the list.
func (c *Client) Popular(ctx context.Context, isCask bool, limit int) (Result, error) {
	d30, _ := paths(isCask)
	body, at, stale, err := c.get(ctx, d30)
	if err != nil {
		return Result{}, err
	}
	entries, err := ParseAnalytics(body, isCask)
	if err != nil {
		return Result{}, err
	}
	return Result{Entries: Top(entries, limit), Stale: stale, FetchedAt: at}, nil
}

// Trending returns the packages of one kind whose installs are rising fastest.
func (c *Client) Trending(ctx context.Context, isCask bool, limit int) (Result, error) {
	d30, d90 := paths(isCask)
	b30, at30, stale30, err := c.get(ctx, d30)
	if err != nil {
		return Result{}, err
	}
	b90, at90, stale90, err := c.get(ctx, d90)
	if err != nil {
		return Result{}, err
	}
	e30, err := ParseAnalytics(b30, isCask)
	if err != nil {
		return Result{}, err
	}
	e90, err := ParseAnalytics(b90, isCask)
	if err != nil {
		return Result{}, err
	}
	at := at30
	if at90.Before(at) {
		at = at90
	}
	return Result{Entries: Rising(e30, e90, limit), Stale: stale30 || stale90, FetchedAt: at}, nil
}

// Counts returns the 30 day install count of every listed package of one
// kind, keyed by name, for sorting search results.
func (c *Client) Counts(ctx context.Context, isCask bool) (map[string]int, error) {
	d30, _ := paths(isCask)
	body, _, _, err := c.get(ctx, d30)
	if err != nil {
		return nil, err
	}
	entries, err := ParseAnalytics(body, isCask)
	if err != nil {
		return nil, err
	}
	m := make(map[string]int, len(entries))
	for _, e := range entries {
		m[e.Name] = e.Count
	}
	return m, nil
}

// Top returns the first limit entries by install count.
func Top(entries []Entry, limit int) []Entry {
	sorted := append([]Entry(nil), entries...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Count > sorted[j].Count })
	if limit > 0 && len(sorted) > limit {
		sorted = sorted[:limit]
	}
	return sorted
}

// Rising compares each package's daily install rate over the last 30 days
// with its rate over the 60 days before that (the 90 day file minus the 30
// day file) and returns those that grew the most. Packages with too few
// installs in either period are left out because their
// growth can't be told honestly.
func Rising(e30, e90 []Entry, limit int) []Entry {
	total90 := make(map[string]int, len(e90))
	for _, e := range e90 {
		total90[e.Name] = e.Count
	}
	var out []Entry
	for _, e := range e30 {
		if e.Count < minTrendingCount {
			continue
		}
		prev := total90[e.Name] - e.Count
		if prev < minTrendingBefore {
			continue
		}
		ratio := (float64(e.Count) / 30) / (float64(prev) / 60)
		if ratio <= 1 {
			continue
		}
		e.Growth = int(math.Round((ratio - 1) * 100))
		out = append(out, e)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Growth > out[j].Growth })
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out
}
