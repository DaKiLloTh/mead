package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"

	"mead/internal/brew"
	"mead/internal/ghtoken"
	"mead/internal/keychain"
	"mead/internal/redact"
	"mead/internal/releasenotes"
)

// A made-up token, never a real one.
const appToken = "github_pat_" + "11APP0APP0APP0APP0_APP0APP0APP0abcd"

// tokenApp is an App whose Keychain is a fake, so a test never touches the real one.
func tokenApp(t *testing.T) (*App, *keychain.Memory) {
	t.Helper()
	redact.SetSecret("")
	t.Cleanup(func() { redact.SetSecret("") })
	kc := &keychain.Memory{}
	a := &App{ctx: t.Context()}
	a.token.keys = kc
	return a, kc
}

func TestNoTokenToBeginWith(t *testing.T) {
	a, kc := tokenApp(t)
	if st := a.GitHubTokenStatus(); st.Saved || st.Last4 != "" {
		t.Errorf("status = %+v", st)
	}
	if redact.Secret() != "" {
		t.Error("a secret was registered with nothing saved")
	}
	for _, kv := range brew.Env() {
		if strings.HasPrefix(kv, "HOMEBREW_GITHUB_API_TOKEN=") && os.Getenv("HOMEBREW_GITHUB_API_TOKEN") == "" {
			t.Errorf("brew was given a token: %s", kv)
		}
	}
	if kc.Calls["set"] != 0 {
		t.Error("something was written to the Keychain")
	}
}

func TestSavingATokenKeepsItInTheKeychainAndShowsOnlyItsEnd(t *testing.T) {
	a, kc := tokenApp(t)
	st, err := a.SaveGitHubToken("  " + appToken + " ")
	if err != nil {
		t.Fatal(err)
	}
	if !st.Saved || st.Last4 != "abcd" {
		t.Errorf("status = %+v", st)
	}
	if got, _ := kc.Get(); got != appToken {
		t.Errorf("Keychain has %q", got)
	}
	// What goes to the window never holds the token.
	raw, _ := json.Marshal(st)
	if strings.Contains(string(raw), appToken) || strings.Contains(string(raw), "github_pat") {
		t.Errorf("status carries the token: %s", raw)
	}
	raw, _ = json.Marshal(a.GitHubTokenStatus())
	if strings.Contains(string(raw), "APP0") {
		t.Errorf("status carries the token: %s", raw)
	}
	// Brew gets it in its environment, once, and the token is registered for redaction.
	n := 0
	for _, kv := range brew.Env() {
		if kv == "HOMEBREW_GITHUB_API_TOKEN="+appToken {
			n++
		}
	}
	if n != 1 || redact.Secret() != appToken {
		t.Errorf("brew env had it %d times; registered %q", n, redact.Secret())
	}
}

func TestATokenSavedBeforeIsLoadedFromTheKeychain(t *testing.T) {
	a, kc := tokenApp(t)
	_ = kc.Set(appToken)
	st := a.GitHubTokenStatus()
	if !st.Saved || st.Last4 != "abcd" || redact.Secret() != appToken {
		t.Errorf("status = %+v, registered %q", st, redact.Secret())
	}
	if kc.Calls["get"] != 1 {
		t.Errorf("the Keychain was read %d times, want once", kc.Calls["get"])
	}
	a.GitHubTokenStatus()
	if kc.Calls["get"] != 1 {
		t.Error("the Keychain was read again")
	}
}

func TestALockedKeychainIsNotFatal(t *testing.T) {
	a, kc := tokenApp(t)
	kc.Err = errors.New("locked")
	if st := a.GitHubTokenStatus(); st.Saved {
		t.Errorf("status = %+v", st)
	}
	if _, err := a.SaveGitHubToken(appToken); err == nil || !strings.Contains(err.Error(), "Keychain") {
		t.Errorf("save error = %v", err)
	}
	if redact.Secret() != "" {
		t.Error("a token that wasn't saved was used anyway")
	}
	if _, err := a.RemoveGitHubToken(); err == nil {
		t.Error("remove said nothing")
	}
}

func TestBadTokensAreRefusedBeforeTheKeychain(t *testing.T) {
	a, kc := tokenApp(t)
	for _, bad := range []string{"", "short", "has spaces in the middle of it xx", strings.Repeat("a", 300)} {
		if _, err := a.SaveGitHubToken(bad); err == nil {
			t.Errorf("%q was accepted", bad)
		}
	}
	if kc.Calls["set"] != 0 || redact.Secret() != "" {
		t.Error("a bad token reached the Keychain")
	}
}

func TestRemovingTheToken(t *testing.T) {
	a, kc := tokenApp(t)
	_, _ = a.SaveGitHubToken(appToken)
	st, err := a.RemoveGitHubToken()
	if err != nil || st.Saved || st.Last4 != "" {
		t.Fatalf("status = %+v, %v", st, err)
	}
	if _, err := kc.Get(); !errors.Is(err, keychain.ErrNotFound) {
		t.Error("still in the Keychain")
	}
	if redact.Secret() != "" {
		t.Error("still registered")
	}
	for _, kv := range brew.Env() {
		if kv == "HOMEBREW_GITHUB_API_TOKEN="+appToken {
			t.Error("brew still gets it")
		}
	}
}

// stubRateLimit is GitHub's /rate_limit.
func stubRateLimit(t *testing.T) (*httptest.Server, *[]http.Header, *sync.Mutex) {
	t.Helper()
	var mu sync.Mutex
	var seen []http.Header
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		seen = append(seen, r.Header.Clone())
		mu.Unlock()
		if r.URL.Path != "/rate_limit" {
			t.Errorf("asked for %s", r.URL.Path)
		}
		if r.Header.Get("Authorization") == "Bearer rejected-token-rejected-token" {
			w.WriteHeader(401)
			return
		}
		_, _ = w.Write([]byte(`{"resources":{"core":{"limit":5000,"remaining":4321,"reset":1798459200}}}`))
	}))
	t.Cleanup(srv.Close)
	return srv, &seen, &mu
}

func TestTestTokenUsesTheSavedOneWithoutItComingBack(t *testing.T) {
	a, _ := tokenApp(t)
	srv, seen, _ := stubRateLimit(t)
	a.token.checker = &ghtoken.Checker{BaseURL: srv.URL, HTTP: srv.Client()}
	_, _ = a.SaveGitHubToken(appToken)
	l, err := a.TestGitHubToken("")
	if err != nil || l.Limit != 5000 || l.Remaining != 4321 || !l.Authenticated || l.Resets == "" {
		t.Fatalf("limit = %+v, %v", l, err)
	}
	if len(*seen) != 1 || (*seen)[0].Get("Authorization") != "Bearer "+appToken {
		t.Errorf("requests = %v", *seen)
	}
	raw, _ := json.Marshal(l)
	if strings.Contains(string(raw), "APP0") {
		t.Errorf("the answer carries the token: %s", raw)
	}
}

func TestTestTokenOfATypedOneDoesNotSaveIt(t *testing.T) {
	a, kc := tokenApp(t)
	srv, seen, _ := stubRateLimit(t)
	a.token.checker = &ghtoken.Checker{BaseURL: srv.URL, HTTP: srv.Client()}
	if _, err := a.TestGitHubToken(appToken); err != nil {
		t.Fatal(err)
	}
	if (*seen)[0].Get("Authorization") != "Bearer "+appToken {
		t.Errorf("headers = %v", (*seen)[0])
	}
	if kc.Calls["set"] != 0 || redact.Secret() != "" {
		t.Error("testing a token saved it")
	}
}

func TestTestTokenWithNoneIsAnonymousAndRejectedTokensSayWhy(t *testing.T) {
	a, _ := tokenApp(t)
	srv, seen, _ := stubRateLimit(t)
	a.token.checker = &ghtoken.Checker{BaseURL: srv.URL, HTTP: srv.Client()}
	l, err := a.TestGitHubToken("")
	if err != nil || l.Authenticated || (*seen)[0].Get("Authorization") != "" {
		t.Errorf("anonymous: %+v, %v, %v", l, err, *seen)
	}
	if _, err := a.TestGitHubToken("rejected-token-rejected-token"); !errors.Is(err, ghtoken.ErrRejected) {
		t.Errorf("rejected = %v", err)
	}
	if _, err := a.TestGitHubToken("nope"); err == nil {
		t.Error("a malformed token was sent to GitHub")
	}
	if len(*seen) != 2 {
		t.Errorf("%d requests, want 2 (the malformed one never leaves)", len(*seen))
	}
}

// Release notes ask GitHub with the saved token, and say so when GitHub still limits them.
func TestReleaseNotesUseTheTokenAndPointToTheSettingWhenLimited(t *testing.T) {
	a, _ := tokenApp(t)
	var auth []string
	status := 200
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth = append(auth, r.Header.Get("Authorization"))
		w.WriteHeader(status)
		_, _ = w.Write([]byte(`[]`))
	}))
	defer srv.Close()
	host := strings.TrimPrefix(srv.URL, "http://")
	host = host[:strings.LastIndex(host, ":")]
	a.releases = &releasenotes.Client{BaseURL: srv.URL, HTTP: srv.Client(), Token: redact.Secret, TokenHost: host}
	a.lookup = lookupTool
	_, _ = a.SaveGitHubToken(appToken)
	if _, err := a.ReleaseNotes("tool", false); err != nil {
		t.Fatal(err)
	}
	if len(auth) != 1 || auth[0] != "Bearer "+appToken {
		t.Errorf("Authorization = %q", auth)
	}
	status = 429
	a.releases = &releasenotes.Client{BaseURL: srv.URL, HTTP: srv.Client()}
	n, err := a.ReleaseNotes("tool", false)
	if err != nil || !n.RateLimited || n.URL == "" {
		t.Errorf("limited: %+v, %v", n, err)
	}
}

func lookupTool(_ context.Context, name string, isCask bool) (*brew.BrewPackage, error) {
	return &brew.BrewPackage{Name: name, IsCask: isCask, Homepage: "https://github.com/o/" + name, InstalledVersion: "1.0", Version: "1.2"}, nil
}

// The browser test build points GitHub at a stub, and only it does.
func TestGitHubCanBeStubbedForTests(t *testing.T) {
	oldBase, oldHost := releasenotes.Default.BaseURL, releasenotes.Default.TokenHost
	t.Cleanup(func() { releasenotes.Default.BaseURL, releasenotes.Default.TokenHost = oldBase, oldHost })
	a, _ := tokenApp(t)
	t.Setenv(testGitHubAPI, "http://127.0.0.1:9/")
	a.useStubbedGitHub()
	if releasenotes.Default.BaseURL != "http://127.0.0.1:9" || releasenotes.Default.TokenHost != "127.0.0.1" || a.token.apiBase != "http://127.0.0.1:9" {
		t.Errorf("not stubbed: %q %q %q", releasenotes.Default.BaseURL, releasenotes.Default.TokenHost, a.token.apiBase)
	}
	t.Setenv(testGitHubAPI, "not a url ::")
	releasenotes.Default.BaseURL = ""
	a.useStubbedGitHub()
	if releasenotes.Default.BaseURL != "" {
		t.Error("a bad address was used")
	}
}
