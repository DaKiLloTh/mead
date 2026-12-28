package app

import (
	"context"
	"errors"
	"log"
	"net/url"
	"os"
	"strings"
	"sync"

	"mead/internal/dryrun"
	"mead/internal/ghtoken"
	"mead/internal/keychain"
	"mead/internal/redact"
	"mead/internal/releasenotes"
)

// testGitHubAPI is the variable that points GitHub requests at a stub, for the
// browser test build and go test. The shipped app ignores it.
const testGitHubAPI = "MEAD_GITHUB_API"

// GitHubTokenStatus is what the Settings field shows about the saved token.
// The token itself is never sent to the window: only whether there is one and
// its last four characters.
type GitHubTokenStatus struct {
	Saved bool `json:"saved"`
	// Last4 is the end of the token, such as "ab12".
	Last4 string `json:"last4"`
}

// tokenState holds the optional GitHub token's place in the Keychain. The
// token is read once and kept in memory (see package redact), where brew's
// environment, release notes and the redaction of logs find it.
type tokenState struct {
	once sync.Once
	mu   sync.Mutex
	keys keychain.Store
	// loadErr is why the Keychain couldn't be read, when it couldn't.
	loadErr string
	// apiBase and checker replace GitHub's API in tests.
	apiBase string
	checker *ghtoken.Checker
}

// keychainStore is the Keychain, or the fake a test put in its place.
func (a *App) keychainStore() keychain.Store {
	if a.token.keys == nil {
		a.token.keys = keychain.Default()
	}
	return a.token.keys
}

// loadGitHubToken reads the token from the Keychain, once.
func (a *App) loadGitHubToken() {
	a.token.once.Do(func() {
		a.token.mu.Lock()
		defer a.token.mu.Unlock()
		t, err := a.keychainStore().Get()
		switch {
		case errors.Is(err, keychain.ErrNotFound):
		case err != nil:
			a.token.loadErr = err.Error()
			log.Println("couldn't read the GitHub token from the Keychain")
		default:
			redact.SetSecret(t)
		}
	})
}

// useStubbedGitHub points release notes at a stub GitHub, when a test asked.
func (a *App) useStubbedGitHub() {
	base := os.Getenv(testGitHubAPI)
	if base == "" || !dryrun.Honoured() {
		return
	}
	u, err := url.Parse(base)
	if err != nil || u.Hostname() == "" {
		return
	}
	releasenotes.Default.BaseURL = strings.TrimRight(base, "/")
	releasenotes.Default.TokenHost = u.Hostname()
	a.token.apiBase = strings.TrimRight(base, "/")
}

// GitHubTokenStatus says whether a GitHub token is saved, and how it ends.
func (a *App) GitHubTokenStatus() GitHubTokenStatus {
	a.loadGitHubToken()
	a.token.mu.Lock()
	defer a.token.mu.Unlock()
	t := redact.Secret()
	return GitHubTokenStatus{Saved: t != "", Last4: ghtoken.Last4(t)}
}

// SaveGitHubToken puts the token in the Keychain. It is used for release notes
// and handed to brew as HOMEBREW_GITHUB_API_TOKEN, and nothing else. It is
// not written to mead's files or to brew.env.
func (a *App) SaveGitHubToken(token string) (GitHubTokenStatus, error) {
	a.loadGitHubToken()
	token, err := ghtoken.Validate(token)
	if err != nil {
		return a.GitHubTokenStatus(), err
	}
	a.token.mu.Lock()
	if err := a.keychainStore().Set(token); err != nil {
		a.token.mu.Unlock()
		return a.GitHubTokenStatus(), errors.New("couldn't save the token in the Keychain: " + redact.Scrub(err.Error()))
	}
	redact.SetSecret(token)
	a.token.mu.Unlock()
	return a.GitHubTokenStatus(), nil
}

// RemoveGitHubToken deletes the token from the Keychain.
func (a *App) RemoveGitHubToken() (GitHubTokenStatus, error) {
	a.loadGitHubToken()
	a.token.mu.Lock()
	if err := a.keychainStore().Delete(); err != nil {
		a.token.mu.Unlock()
		return a.GitHubTokenStatus(), errors.New("couldn't remove the token from the Keychain: " + redact.Scrub(err.Error()))
	}
	redact.SetSecret("")
	a.token.mu.Unlock()
	return a.GitHubTokenStatus(), nil
}

// TestGitHubToken asks GitHub how many requests the token allows, with one
// request to api.github.com/rate_limit, which doesn't count against the limit.
// An empty token tests the saved one, so it never has to come back to the
// window.
func (a *App) TestGitHubToken(token string) (ghtoken.Limit, error) {
	a.loadGitHubToken()
	token = strings.TrimSpace(token)
	if token == "" {
		token = redact.Secret()
	} else if t, err := ghtoken.Validate(token); err != nil {
		return ghtoken.Limit{}, err
	} else {
		token = t
	}
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.githubChecker().Check(ctx, token)
}

func (a *App) githubChecker() ghtoken.Checker {
	if a.token.checker != nil {
		return *a.token.checker
	}
	return ghtoken.Checker{BaseURL: a.token.apiBase}
}
