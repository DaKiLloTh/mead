package releasenotes

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestRepo(t *testing.T) {
	tests := []struct {
		name  string
		urls  []string
		owner string
		repo  string
	}{
		{"homepage", []string{"https://github.com/jqlang/jq"}, "jqlang", "jq"},
		{"trailing slash and page", []string{"https://github.com/jqlang/jq/releases/"}, "jqlang", "jq"},
		{"source archive", []string{"https://example.com", "https://github.com/BurntSushi/ripgrep/archive/refs/tags/14.1.1.tar.gz"}, "BurntSushi", "ripgrep"},
		{"git suffix", []string{"git://github.com/foo/bar.git"}, "foo", "bar"},
		{"dots in the name", []string{"https://github.com/foo/bar.js"}, "foo", "bar.js"},
		{"www", []string{"https://www.github.com/foo/bar"}, "foo", "bar"},
		{"first one wins", []string{"https://github.com/a/b", "https://github.com/c/d"}, "a", "b"},
		{"not github", []string{"https://gitlab.com/foo/bar", "https://notgithub.com/foo/bar", "https://github.com.evil.example/foo/bar"}, "", ""},
		{"an owner alone", []string{"https://github.com/foo"}, "", ""},
		{"not a repository", []string{"https://github.com/orgs/foo/people", "https://github.com/sponsors/foo"}, "", ""},
		{"nonsense", []string{"", "::", "ftp://github.com/a/b"}, "", ""},
		{"dot paths", []string{"https://github.com/../x", "https://github.com/x/..", "https://github.com/./x", "https://github.com/x/."}, "", ""},
		{"dot path then a real one", []string{"https://github.com/../x", "https://github.com/a/b"}, "a", "b"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			owner, repo, ok := Repo(tt.urls...)
			if owner != tt.owner || repo != tt.repo || ok != (tt.owner != "") {
				t.Errorf("Repo = %q, %q, %v", owner, repo, ok)
			}
		})
	}
}

const releasesJSON = `[
 {"tag_name":"v2.1.0-rc1","name":"2.1.0 candidate","body":"rc","html_url":"https://github.com/o/r/releases/tag/v2.1.0-rc1","prerelease":true},
 {"tag_name":"v2.0.1","name":"Two point oh one","body":"  Fixes **a bug**.\r\n- one\r\n- two  ","html_url":"https://github.com/o/r/releases/tag/v2.0.1","published_at":"2026-12-02T10:00:00Z"},
 {"tag_name":"v2.0.0","name":"","body":"Big release","html_url":"https://github.com/o/r/releases/tag/v2.0.0","published_at":"2026-11-20T10:00:00Z"},
 {"tag_name":"draft-3","body":"x","draft":true},
 {"tag_name":"v1.9.0","name":"1.9","body":"old","html_url":"https://github.com/o/r/releases/tag/v1.9.0"},
 {"tag_name":"v1.10.0","name":"1.10","body":"older but a bigger number than 1.9","html_url":"u"},
 {"tag_name":"","body":"no tag"}
]`

func TestParseLeavesOutDraftsAndPrereleases(t *testing.T) {
	got, err := Parse([]byte(releasesJSON))
	if err != nil {
		t.Fatal(err)
	}
	var tags []string
	for _, r := range got {
		tags = append(tags, r.Tag)
	}
	if want := []string{"v2.0.1", "v2.0.0", "v1.9.0", "v1.10.0"}; !reflect.DeepEqual(tags, want) {
		t.Errorf("tags = %v", tags)
	}
	if got[0].Body != "Fixes **a bug**.\r\n- one\r\n- two" || got[0].Published != "2026-12-02T10:00:00Z" {
		t.Errorf("first = %+v", got[0])
	}
	if _, err := Parse([]byte(`{"message":"Not Found"}`)); err == nil {
		t.Error("an object was read as a list of releases")
	}
}

func TestBetween(t *testing.T) {
	all, _ := Parse([]byte(releasesJSON))
	tags := func(rs []Release) []string {
		out := []string{}
		for _, r := range rs {
			out = append(out, r.Tag)
		}
		return out
	}
	tests := []struct {
		name              string
		installed, latest string
		want              []string
	}{
		{"everything since", "1.10.0", "2.0.1", []string{"v2.0.1", "v2.0.0"}},
		{"only the newest", "2.0.0", "2.0.1", []string{"v2.0.1"}},
		{"a revision on the installed version", "2.0.0_1", "2.0.1", []string{"v2.0.1"}},
		{"numbers, not text: 1.10 is after 1.9", "1.9.0", "1.10.0", []string{"v1.10.0"}},
		{"nothing newer than the latest", "1.0", "1.9.0", []string{"v1.9.0"}},
		{"already up to date", "2.0.1", "2.0.1", []string{}},
		{"not installed shows the latest only", "", "2.0.0", []string{"v2.0.0"}},
		{"no latest", "1.0", "", []string{}},
		{"no release for that version", "1.0", "0.5", []string{}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := tags(Between(all, tt.installed, tt.latest)); !reflect.DeepEqual(got, tt.want) {
				t.Errorf("Between = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestBetweenPrefixesAndLimits(t *testing.T) {
	if tagVersion("jq-1.8.1") != "1.8.1" || tagVersion("release-3") != "3" || tagVersion("v2") != "2" || tagVersion("nightly") != "" {
		t.Error("tag versions are wrong")
	}
	var many []Release
	for i := 9; i >= 1; i-- {
		many = append(many, Release{Tag: "v1." + string(rune('0'+i)), Body: strings.Repeat("é", maxBody+10)})
	}
	got := Between(many, "1.0", "1.9")
	if len(got) != maxReleases || got[0].Tag != "v1.9" {
		t.Errorf("got %d releases, first %q", len(got), got[0].Tag)
	}
	if body := got[0].Body; len([]rune(body)) != maxBody+1 || !strings.HasSuffix(body, "…") {
		t.Errorf("body has %d characters", len([]rune(body)))
	}
}

func fakeGitHub(t *testing.T, status int, body string, hits *atomic.Int32, header http.Header) *Client {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if r.URL.Path != "/repos/o/r/releases" || r.URL.Query().Get("per_page") != "30" {
			t.Errorf("asked for %s", r.URL)
		}
		if r.Header.Get("Authorization") != "" || r.Header.Get("User-Agent") != "mead" || r.Header.Get("Cookie") != "" {
			t.Errorf("headers = %v", r.Header)
		}
		for k, v := range header {
			w.Header()[k] = v
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	return &Client{BaseURL: srv.URL, HTTP: srv.Client()}
}

func TestNotesAreFetchedOnceAndKeptForAnHour(t *testing.T) {
	var hits atomic.Int32
	c := fakeGitHub(t, 200, releasesJSON, &hits, nil)
	now := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)
	c.Now = func() time.Time { return now }
	for range 2 {
		n, err := c.Notes(t.Context(), "https://github.com/o/r", "", "1.10.0", "2.0.1")
		if err != nil || n.Repo != "o/r" || n.URL != "https://github.com/o/r/releases" || len(n.Releases) != 2 {
			t.Fatalf("notes = %+v, %v", n, err)
		}
	}
	if hits.Load() != 1 {
		t.Errorf("asked GitHub %d times", hits.Load())
	}
	now = now.Add(61 * time.Minute)
	if _, err := c.Notes(t.Context(), "https://github.com/o/r", "", "1.10.0", "2.0.1"); err != nil || hits.Load() != 2 {
		t.Errorf("after an hour: %v, %d requests", err, hits.Load())
	}
}

func TestNotesWithNoReleasesOrNoRepository(t *testing.T) {
	var hits atomic.Int32
	c := fakeGitHub(t, 404, `{"message":"Not Found"}`, &hits, nil)
	n, err := c.Notes(t.Context(), "https://example.com/tool", "https://github.com/o/r/archive/v2.tar.gz", "1", "2")
	if err != nil || n.Repo != "o/r" || len(n.Releases) != 0 || n.Releases == nil || n.URL != "https://github.com/o/r/releases" {
		t.Errorf("404: %+v, %v", n, err)
	}
	// Away from GitHub nothing is asked, and the homepage is the link.
	n, err = c.Notes(t.Context(), "https://example.com/tool", "https://example.com/tool.tar.gz", "1", "2")
	if err != nil || n.Repo != "" || n.URL != "https://example.com/tool" || len(n.Releases) != 0 || hits.Load() != 1 {
		t.Errorf("not on GitHub: %+v, %v, %d requests", n, err, hits.Load())
	}
}

func TestNotesErrors(t *testing.T) {
	var hits atomic.Int32
	limited := fakeGitHub(t, 403, `{"message":"API rate limit exceeded"}`, &hits, http.Header{"X-Ratelimit-Remaining": {"0"}})
	if _, err := limited.Notes(t.Context(), "https://github.com/o/r", "", "1", "2"); err != ErrRateLimited {
		t.Errorf("403 with no requests left = %v", err)
	}
	tooMany := fakeGitHub(t, 429, ``, &hits, nil)
	if _, err := tooMany.Notes(t.Context(), "https://github.com/o/r", "", "1", "2"); err != ErrRateLimited {
		t.Errorf("429 = %v", err)
	}
	broken := fakeGitHub(t, 500, `oops`, &hits, nil)
	n, err := broken.Notes(t.Context(), "https://github.com/o/r", "", "1", "2")
	if err == nil || !strings.Contains(err.Error(), "500") || n.URL == "" {
		t.Errorf("500 = %+v, %v", n, err)
	}
	if _, ok := broken.cache["o/r"]; ok {
		t.Error("a failure was kept")
	}
	garbage := fakeGitHub(t, 200, `{"not":"a list"}`, &hits, nil)
	if _, err := garbage.Notes(t.Context(), "https://github.com/o/r", "", "1", "2"); err == nil {
		t.Error("garbage was accepted")
	}
	offline := &Client{BaseURL: "http://127.0.0.1:1"}
	if _, err := offline.Notes(t.Context(), "https://github.com/o/r", "", "1", "2"); err == nil || !strings.Contains(err.Error(), "couldn't reach GitHub") {
		t.Errorf("offline = %v", err)
	}
}

func TestWebURL(t *testing.T) {
	for in, want := range map[string]string{
		"https://example.com/tool": "https://example.com/tool",
		" http://example.com ":     "http://example.com",
		"smb://host/share":         "",
		"vnc://host":               "",
		"ssh://host":               "",
		"x-apple.systempreferences:com.apple.preference.security": "",
		"javascript:alert(1)": "",
		"file:///etc/passwd":  "",
		"https://":            "",
		"example.com":         "",
		"":                    "",
	} {
		if got := WebURL(in); got != want {
			t.Errorf("WebURL(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestNotesDropsAHomepageThatIsNotWeb(t *testing.T) {
	c := fakeGitHub(t, 404, `{}`, new(atomic.Int32), nil)
	n, err := c.Notes(t.Context(), "smb://host/share", "https://example.com/t.tar.gz", "1", "2")
	if err != nil || n.URL != "" {
		t.Errorf("smb homepage: %+v, %v", n, err)
	}
}

// A made-up token, never a real one.
const testToken = "ghp_" + "Test1Test1Test1Test1Test1Test1Test1"

// serverSeeing records the Authorization header of each request it gets.
func serverSeeing(t *testing.T, seen *[]string) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		*seen = append(*seen, r.Header.Get("Authorization"))
		_, _ = w.Write([]byte(releasesJSON))
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestTheSavedTokenGoesAsABearerTokenToTheAPIHostOnly(t *testing.T) {
	var seen []string
	srv := serverSeeing(t, &seen)
	u, _ := url.Parse(srv.URL)
	c := &Client{BaseURL: srv.URL, HTTP: srv.Client(), Token: func() string { return " " + testToken + "\n" }, TokenHost: u.Hostname()}
	if _, err := c.Notes(t.Context(), "https://github.com/o/r", "", "1.10.0", "2.0.1"); err != nil {
		t.Fatal(err)
	}
	if len(seen) != 1 || seen[0] != "Bearer "+testToken {
		t.Errorf("Authorization = %q", seen)
	}
}

func TestTheTokenIsNotSentToAnyOtherHost(t *testing.T) {
	var seen []string
	srv := serverSeeing(t, &seen)
	// The test server is on 127.0.0.1, not api.github.com, so the token stays home.
	c := &Client{BaseURL: srv.URL, HTTP: srv.Client(), Token: func() string { return testToken }}
	if _, err := c.Notes(t.Context(), "https://github.com/o/r", "", "1.10.0", "2.0.1"); err != nil {
		t.Fatal(err)
	}
	if len(seen) != 1 || seen[0] != "" {
		t.Errorf("Authorization = %q, want none", seen)
	}
	// Not over plain http to the real host either.
	req, _ := http.NewRequest("GET", "http://api.github.com/x", nil)
	c.authorize(req)
	if req.Header.Get("Authorization") != "" {
		t.Error("sent over http")
	}
	req, _ = http.NewRequest("GET", "https://api.github.com/x", nil)
	c.authorize(req)
	if req.Header.Get("Authorization") != "Bearer "+testToken {
		t.Error("not sent to api.github.com over https")
	}
	req, _ = http.NewRequest("GET", "https://api.github.com.evil.example/x", nil)
	c.authorize(req)
	if req.Header.Get("Authorization") != "" {
		t.Error("sent to a look-alike host")
	}
}

func TestNoTokenMeansAnAnonymousRequest(t *testing.T) {
	var seen []string
	srv := serverSeeing(t, &seen)
	u, _ := url.Parse(srv.URL)
	for _, tok := range []func() string{nil, func() string { return "" }, func() string { return "  " }} {
		seen = nil
		c := &Client{BaseURL: srv.URL, HTTP: srv.Client(), Token: tok, TokenHost: u.Hostname()}
		if _, err := c.Notes(t.Context(), "https://github.com/o/r", "", "1.10.0", "2.0.1"); err != nil {
			t.Fatal(err)
		}
		if len(seen) != 1 || seen[0] != "" {
			t.Errorf("Authorization = %q", seen)
		}
	}
}
