package app

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/releasenotes"
)

func TestReleaseNotesThroughTheApp(t *testing.T) {
	var asked []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.Path)
		_, _ = w.Write([]byte(`[{"tag_name":"v1.2","body":"New things","html_url":"https://github.com/o/tool/releases/tag/v1.2"},{"tag_name":"v1.0","body":"old"}]`))
	}))
	defer srv.Close()
	a := &App{
		ctx:      t.Context(),
		releases: &releasenotes.Client{BaseURL: srv.URL, HTTP: srv.Client()},
		lookup: func(_ context.Context, name string, isCask bool) (*brew.BrewPackage, error) {
			if name == "gone" {
				return nil, errors.New("no such package")
			}
			return &brew.BrewPackage{Name: name, IsCask: isCask, Homepage: "https://github.com/o/" + name, InstalledVersion: "1.0_1", Version: "1.2"}, nil
		},
	}
	n, err := a.ReleaseNotes("tool", false)
	if err != nil || len(n.Releases) != 1 || n.Releases[0].Body != "New things" || n.Repo != "o/tool" {
		t.Fatalf("notes = %+v, %v", n, err)
	}
	if len(asked) != 1 || asked[0] != "/repos/o/tool/releases" {
		t.Errorf("asked %v", asked)
	}
	// A cask's build number after the comma is left out of the comparison.
	lookup := a.lookup
	a.lookup = func(context.Context, string, bool) (*brew.BrewPackage, error) {
		return &brew.BrewPackage{IsCask: true, Homepage: "https://github.com/o/tool", InstalledVersion: "1.0,100", Version: "1.2,140"}, nil
	}
	if n, err := a.ReleaseNotes("tool", true); err != nil || len(n.Releases) != 1 {
		t.Errorf("cask = %+v, %v", n, err)
	}
	a.lookup = lookup
	if _, err := a.ReleaseNotes("gone", false); err == nil || !strings.Contains(err.Error(), "no such") {
		t.Errorf("lookup error = %v", err)
	}
	if _, err := a.ReleaseNotes("--bad name", false); err == nil {
		t.Error("an invalid name was looked up")
	}
}
