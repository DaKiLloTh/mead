// Package ghtoken checks the optional GitHub token the user can save in mead.
// The token raises GitHub's limit on requests from 60 an hour to 5,000. It
// needs no permissions: a fine-grained token with none is enough.
//
// Check makes one request, to api.github.com/rate_limit, which doesn't count
// against the limit, and the token goes nowhere else.
package ghtoken

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode"

	"mead/internal/redact"
)

// APIHost is the one host the token is sent to.
const APIHost = "api.github.com"

// Validate says whether text can be a token, and returns it tidied. It only
// looks at the shape: GitHub is the one that says whether it works.
func Validate(token string) (string, error) {
	token = strings.TrimSpace(token)
	switch {
	case token == "":
		return "", errors.New("paste a token first")
	case len(token) < 20:
		return "", errors.New("that's too short to be a GitHub token")
	case len(token) > 255:
		return "", errors.New("that's too long to be a GitHub token")
	}
	for _, r := range token {
		if r > unicode.MaxASCII || !unicode.IsPrint(r) || unicode.IsSpace(r) {
			return "", errors.New("a token has no spaces or special characters, so it may not have been copied whole")
		}
	}
	return token, nil
}

// Last4 is the end of a token, to tell tokens apart without showing one.
func Last4(token string) string {
	if len(token) < 8 {
		return ""
	}
	return token[len(token)-4:]
}

// Limit is what GitHub says about the requests this token may make.
type Limit struct {
	// Limit is how many requests an hour, and Remaining how many are left.
	Limit     int `json:"limit"`
	Remaining int `json:"remaining"`
	// Resets is when the count starts again, in RFC 3339.
	Resets string `json:"resets"`
	// Authenticated is true when GitHub knew the token. Without one, the
	// limit is the anonymous 60 an hour.
	Authenticated bool `json:"authenticated"`
}

// ErrRejected is GitHub saying it doesn't accept the token.
var ErrRejected = errors.New("GitHub doesn't accept this token. It may have expired, been revoked or been copied wrongly")

// Checker asks GitHub about a token.
type Checker struct {
	HTTP *http.Client
	// BaseURL is GitHub's API. It is replaced in tests.
	BaseURL string
}

// Check makes the one request. An empty token asks as an anonymous caller.
func (c Checker) Check(ctx context.Context, token string) (Limit, error) {
	base := c.BaseURL
	if base == "" {
		base = "https://" + APIHost
	}
	client := c.HTTP
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	// A redirect would carry the token somewhere else, so none is followed.
	noRedirect := *client
	noRedirect.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	client = &noRedirect
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/rate_limit", nil)
	if err != nil {
		return Limit{}, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	req.Header.Set("User-Agent", "mead")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := client.Do(req)
	if err != nil {
		return Limit{}, fmt.Errorf("couldn't reach GitHub: %s", redact.Scrub(err.Error()))
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return Limit{}, fmt.Errorf("couldn't reach GitHub: %s", redact.Scrub(err.Error()))
	}
	if resp.StatusCode == http.StatusUnauthorized {
		return Limit{}, ErrRejected
	}
	if resp.StatusCode != http.StatusOK {
		return Limit{}, fmt.Errorf("GitHub answered %s", resp.Status)
	}
	var parsed struct {
		Resources struct {
			Core struct {
				Limit     int   `json:"limit"`
				Remaining int   `json:"remaining"`
				Reset     int64 `json:"reset"`
			} `json:"core"`
		} `json:"resources"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return Limit{}, fmt.Errorf("reading GitHub's answer: %w", err)
	}
	core := parsed.Resources.Core
	l := Limit{Limit: core.Limit, Remaining: core.Remaining, Authenticated: token != ""}
	if core.Reset > 0 {
		l.Resets = time.Unix(core.Reset, 0).UTC().Format(time.RFC3339)
	}
	return l, nil
}
