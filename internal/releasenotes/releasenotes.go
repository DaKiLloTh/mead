// Package releasenotes finds what's new in a package's update. It reads the
// package's GitHub releases when its homepage or source URL is on github.com,
// through GitHub's public API.
//
// The only thing sent is a request for one repository's releases, made when
// the user asks to see them (or an assistant asks for them), and the answer is
// kept for an hour. mead never looks at anything else on GitHub. Without a
// token the request is anonymous. If the user saved a GitHub token in mead's
// settings, it goes along as a bearer token, to api.github.com and nowhere else.
package releasenotes

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"mead/internal/brew"
	"mead/internal/redact"
)

// Release is one GitHub release.
type Release struct {
	Tag       string `json:"tag"`
	Name      string `json:"name"`
	Body      string `json:"body"`
	URL       string `json:"url"`
	Published string `json:"published"` // RFC 3339, or empty
}

// Notes is what's new in an update.
type Notes struct {
	// Repo is the GitHub repository, such as "jqlang/jq", or empty when the
	// package isn't on GitHub.
	Repo string `json:"repo"`
	// URL is where to read more: the repository's releases page, or the
	// package's homepage when it isn't on GitHub. It can be empty.
	URL string `json:"url"`
	// Releases are the ones after the installed version, up to the latest,
	// newest first. Empty when there are none to show.
	Releases []Release `json:"releases"`
	// RateLimited says GitHub had limited requests from this Mac, so the
	// releases couldn't be fetched. A GitHub token in mead's settings raises
	// the limit.
	RateLimited bool `json:"rateLimited,omitempty"`
}

const (
	maxReleases = 5
	maxBody     = 4000 // characters of each release's text
	maxResponse = 4 << 20
	cacheFor    = time.Hour
)

var githubPath = regexp.MustCompile(`^/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git)?(?:/|$)`)

// isDots is true for "." and "..", which are paths, not owners or repositories.
func isDots(s string) bool { return s == "." || s == ".." }

// WebURL returns raw if it's an http or https link, and "" for anything
// else. A formula's homepage is third-party text, and a link such as
// smb://host/share or vnc:// would open another program when clicked.
func WebURL(raw string) string {
	raw = strings.TrimSpace(raw)
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" {
		return ""
	}
	return raw
}

// Repo finds the GitHub repository in the first of urls that's on github.com,
// as owner and name. Gists, the site's own pages and anything else that isn't
// a repository don't count.
func Repo(urls ...string) (owner, name string, ok bool) {
	for _, raw := range urls {
		u, err := url.Parse(strings.TrimSpace(raw))
		if err != nil || (u.Scheme != "https" && u.Scheme != "http" && u.Scheme != "git") {
			continue
		}
		if !strings.EqualFold(u.Hostname(), "github.com") && !strings.EqualFold(u.Hostname(), "www.github.com") {
			continue
		}
		m := githubPath.FindStringSubmatch(u.Path)
		if m == nil || githubReserved[strings.ToLower(m[1])] || isDots(m[1]) || isDots(m[2]) {
			continue
		}
		return m[1], m[2], true
	}
	return "", "", false
}

// githubReserved are the first parts of github.com paths that aren't owners.
var githubReserved = map[string]bool{
	"orgs": true, "sponsors": true, "topics": true, "settings": true, "marketplace": true, "features": true, "about": true,
}

type apiRelease struct {
	TagName     string `json:"tag_name"`
	Name        string `json:"name"`
	Body        string `json:"body"`
	HTMLURL     string `json:"html_url"`
	PublishedAt string `json:"published_at"`
	Draft       bool   `json:"draft"`
	Prerelease  bool   `json:"prerelease"`
}

// Parse reads GitHub's list of releases, leaving out drafts and pre-releases.
func Parse(data []byte) ([]Release, error) {
	var raw []apiRelease
	if err := json.Unmarshal(data, &raw); err != nil {
		return nil, fmt.Errorf("reading GitHub's releases: %w", err)
	}
	out := []Release{}
	for _, r := range raw {
		if r.Draft || r.Prerelease || r.TagName == "" {
			continue
		}
		out = append(out, Release{Tag: r.TagName, Name: r.Name, Body: strings.TrimSpace(r.Body), URL: r.HTMLURL, Published: r.PublishedAt})
	}
	return out, nil
}

var (
	tagPrefix = regexp.MustCompile(`^\D*`)
	revision  = regexp.MustCompile(`_\d+$`)
)

// tagVersion is the version in a tag: "v1.2", "jq-1.8.1" and "release-3" give
// 1.2, 1.8.1 and 3.
func tagVersion(tag string) string {
	return tagPrefix.ReplaceAllString(strings.TrimSpace(tag), "")
}

// Between picks the releases after the installed version, up to the latest,
// newest first and at most a few of them. Without an installed version it's
// only the latest. Text that's long is cut short.
func Between(releases []Release, installed, latest string) []Release {
	installed = revision.ReplaceAllString(strings.TrimSpace(installed), "")
	latest = revision.ReplaceAllString(strings.TrimSpace(latest), "")
	out := []Release{}
	for _, r := range releases {
		v := tagVersion(r.Tag)
		if v == "" || latest == "" {
			continue
		}
		after := installed == "" && brew.CompareVersions(v, latest) == 0 ||
			installed != "" && brew.CompareVersions(v, installed) > 0
		if !after || brew.CompareVersions(v, latest) > 0 {
			continue
		}
		r.Body = shorten(r.Body)
		out = append(out, r)
		if len(out) == maxReleases {
			break
		}
	}
	return out
}

func shorten(s string) string {
	if utf8.RuneCountInString(s) <= maxBody {
		return s
	}
	cut := []rune(s)[:maxBody]
	return strings.TrimSpace(string(cut)) + "…"
}

// ErrRateLimited is GitHub saying it's had enough requests from this Mac.
var ErrRateLimited = errors.New("GitHub has limited requests from this Mac for now, so the release notes can't be fetched. Try again later, or read them on GitHub")

// APIHost is the one host the token is sent to.
const APIHost = "api.github.com"

// Client fetches release notes and remembers them for an hour.
type Client struct {
	HTTP    *http.Client
	BaseURL string // GitHub's API, replaced in tests
	Now     func() time.Time
	// Token gives the GitHub token the user saved, or "". Nil or empty means
	// the request is anonymous.
	Token func() string
	// TokenHost is the host the token may be sent to. It is APIHost unless a
	// test points BaseURL at a server of its own.
	TokenHost string

	mu    sync.Mutex
	cache map[string]cached
}

type cached struct {
	releases []Release
	at       time.Time
}

// Default is the client mead uses. It sends the GitHub token the user saved in
// mead's settings, if there is one (see package redact for where it is kept in
// memory); the MCP server runs in another process, where there never is one.
var Default = &Client{Token: redact.Secret}

func (c *Client) get(ctx context.Context, owner, name string) ([]Release, error) {
	now := time.Now
	if c.Now != nil {
		now = c.Now
	}
	key := strings.ToLower(owner + "/" + name)
	c.mu.Lock()
	if hit, ok := c.cache[key]; ok && now().Sub(hit.at) < cacheFor {
		c.mu.Unlock()
		return hit.releases, nil
	}
	c.mu.Unlock()

	base := c.BaseURL
	if base == "" {
		base = "https://api.github.com"
	}
	client := c.HTTP
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/repos/%s/%s/releases?per_page=30", base, url.PathEscape(owner), url.PathEscape(name)), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	req.Header.Set("User-Agent", "mead")
	c.authorize(req)
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("couldn't reach GitHub: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponse))
	if err != nil {
		return nil, fmt.Errorf("couldn't reach GitHub: %w", err)
	}
	var releases []Release
	switch {
	case resp.StatusCode == http.StatusNotFound:
		releases = []Release{} // no such repository, or it has no releases
	case resp.StatusCode == http.StatusTooManyRequests,
		resp.StatusCode == http.StatusForbidden && resp.Header.Get("X-RateLimit-Remaining") == "0":
		return nil, ErrRateLimited
	case resp.StatusCode != http.StatusOK:
		return nil, fmt.Errorf("GitHub answered %s", resp.Status)
	default:
		if releases, err = Parse(body); err != nil {
			return nil, err
		}
	}
	c.mu.Lock()
	if c.cache == nil {
		c.cache = map[string]cached{}
	}
	c.cache[key] = cached{releases: releases, at: now()}
	c.mu.Unlock()
	return releases, nil
}

// authorize adds the user's token to a request, only when it goes to GitHub's
// API host.
func (c *Client) authorize(req *http.Request) {
	if c.Token == nil {
		return
	}
	host := c.TokenHost
	if host == "" {
		host = APIHost
	}
	if !strings.EqualFold(req.URL.Hostname(), host) || req.URL.Scheme != "https" && host == APIHost {
		return
	}
	if token := strings.TrimSpace(c.Token()); token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
}

// Notes is what's new in going from the installed version to the latest. The
// homepage and source are where the package says it lives. A package that isn't
// on GitHub gets no releases, and a link to its homepage.
func (c *Client) Notes(ctx context.Context, homepage, source, installed, latest string) (Notes, error) {
	owner, name, ok := Repo(homepage, source)
	if !ok {
		return Notes{Releases: []Release{}, URL: WebURL(homepage)}, nil
	}
	notes := Notes{Repo: owner + "/" + name, URL: fmt.Sprintf("https://github.com/%s/%s/releases", owner, name), Releases: []Release{}}
	releases, err := c.get(ctx, owner, name)
	if err != nil {
		return notes, err
	}
	notes.Releases = Between(releases, installed, latest)
	return notes, nil
}

// ForPackage is Notes for going from the installed version of p to its latest.
func (c *Client) ForPackage(ctx context.Context, p *brew.BrewPackage) (Notes, error) {
	installed, latest := p.InstalledVersion, p.Version
	if p.IsCask {
		// Casks put a build number after the version, "4.3.9,147".
		installed, _, _ = strings.Cut(installed, ",")
		latest, _, _ = strings.Cut(latest, ",")
	}
	return c.Notes(ctx, p.Homepage, p.SourceURL, installed, latest)
}
