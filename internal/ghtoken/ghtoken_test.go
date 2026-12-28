package ghtoken

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// A made-up token, never a real one.
const fake = "github_pat_" + "11FAKE0FAKE0FAKE0FAKE0_FAKE0FAKE0"

func TestValidate(t *testing.T) {
	good := []string{fake, "  " + fake + "\n", "ghp_" + strings.Repeat("a", 36), strings.Repeat("0", 40)}
	for _, g := range good {
		if got, err := Validate(g); err != nil || got != strings.TrimSpace(g) {
			t.Errorf("Validate(%q) = %q, %v", g, got, err)
		}
	}
	bad := []string{"", "   ", "short", "ghp_ has a space inside it abcdef", "ghp_" + strings.Repeat("é", 20), "ghp_" + strings.Repeat("a", 300), "ghp_abc\x00def" + strings.Repeat("a", 20)}
	for _, b := range bad {
		if _, err := Validate(b); err == nil {
			t.Errorf("Validate(%q) accepted it", b)
		}
	}
}

func TestLast4(t *testing.T) {
	if Last4(fake) != "FAKE0FAKE0"[6:] {
		t.Errorf("got %q", Last4(fake))
	}
	if Last4("abc") != "" {
		t.Error("a short value must show nothing")
	}
}

func stub(t *testing.T, status int, body string, seen *http.Header) Checker {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/rate_limit" || r.Method != http.MethodGet {
			t.Errorf("asked for %s %s", r.Method, r.URL)
		}
		if seen != nil {
			*seen = r.Header.Clone()
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	return Checker{BaseURL: srv.URL, HTTP: srv.Client()}
}

const rateJSON = `{"resources":{"core":{"limit":5000,"remaining":4990,"reset":1798459200}},"rate":{"limit":5000}}`

func TestCheckReadsTheLimit(t *testing.T) {
	var h http.Header
	l, err := stub(t, 200, rateJSON, &h).Check(context.Background(), fake)
	if err != nil {
		t.Fatal(err)
	}
	want := time.Unix(1798459200, 0).UTC().Format(time.RFC3339)
	if l.Limit != 5000 || l.Remaining != 4990 || l.Resets != want || !l.Authenticated {
		t.Errorf("limit = %+v", l)
	}
	if h.Get("Authorization") != "Bearer "+fake || h.Get("User-Agent") != "mead" {
		t.Errorf("headers = %v", h)
	}
}

func TestCheckWithoutATokenIsAnonymous(t *testing.T) {
	var h http.Header
	l, err := stub(t, 200, `{"resources":{"core":{"limit":60,"remaining":58,"reset":0}}}`, &h).Check(context.Background(), "")
	if err != nil || l.Authenticated || l.Limit != 60 || l.Resets != "" {
		t.Errorf("%+v, %v", l, err)
	}
	if h.Get("Authorization") != "" {
		t.Error("an anonymous check sent a token")
	}
}

func TestCheckErrors(t *testing.T) {
	if _, err := stub(t, 401, `{"message":"Bad credentials"}`, nil).Check(context.Background(), fake); err != ErrRejected {
		t.Errorf("401 = %v", err)
	}
	if _, err := stub(t, 500, `x`, nil).Check(context.Background(), fake); err == nil || !strings.Contains(err.Error(), "500") {
		t.Errorf("500 = %v", err)
	}
	if _, err := stub(t, 200, `not json`, nil).Check(context.Background(), fake); err == nil {
		t.Error("garbage accepted")
	}
	_, err := (Checker{BaseURL: "http://127.0.0.1:1"}).Check(context.Background(), fake)
	if err == nil || strings.Contains(err.Error(), fake) {
		t.Errorf("offline = %v", err)
	}
}

func TestCheckFollowsNoRedirect(t *testing.T) {
	var paths []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.URL.Path)
		http.Redirect(w, r, "http://127.0.0.1:1/elsewhere", http.StatusFound)
	}))
	t.Cleanup(srv.Close)
	_, err := (Checker{BaseURL: srv.URL, HTTP: srv.Client()}).Check(context.Background(), fake)
	if err == nil || !strings.Contains(err.Error(), "302") {
		t.Errorf("a redirect should be an answer GitHub wouldn't give: %v", err)
	}
	if len(paths) != 1 || paths[0] != "/rate_limit" {
		t.Errorf("paths = %v", paths)
	}
}
