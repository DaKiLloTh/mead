package mcpserver

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/move"
	"mead/internal/store"
)

var brewfilePkgs = []brew.BrewPackage{
	{Name: "wget", FullName: "wget", Tap: "homebrew/core", InstalledOnRequest: true},
	{Name: "openssl@3", FullName: "openssl@3", Tap: "homebrew/core"},
	{Name: "mead", FullName: "dakilloth/mead/mead", Tap: "dakilloth/mead", IsCask: true},
	{Name: "firefox", FullName: "firefox", Tap: "homebrew/cask", IsCask: true},
	{Name: "jq", FullName: "jq", Tap: "homebrew/core", InstalledOnRequest: true},
}

func TestCheckBrewfile(t *testing.T) {
	text := `# my Mac
tap "homebrew/bundle"
tap "someone/tools"
brew "wget"
brew "WGET"
brew "ripgrep", args: ["with-pcre2"]
brew "ripgrep"
brew 'someone/tools/thing'
cask "firefox"
cask "dakilloth/mead/mead"
cask "visual-studio-code"
mas "Xcode", id: 497799835
vscode "golang.go"
`
	got, err := checkBrewfile(text, brewfilePkgs, []string{"homebrew/bundle", "dakilloth/mead"})
	if err != nil {
		t.Fatal(err)
	}
	want := &BrewfileCheck{
		Missing:     []PackageRef{{Name: "ripgrep"}, {Name: "someone/tools/thing"}, {Name: "visual-studio-code", Cask: true}},
		MissingTaps: []string{"someone/tools"},
		Installed:   4,
		Skipped:     []string{`mas "Xcode", id: 497799835`, `vscode "golang.go"`},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v", got)
	}
	if _, err := checkBrewfile("hello", nil, nil); err == nil || !strings.Contains(err.Error(), "Brewfile") {
		t.Errorf("not a Brewfile: %v", err)
	}
	if _, err := checkBrewfile(strings.Repeat("a", maxBrewfile+1), nil, nil); err == nil {
		t.Error("a huge Brewfile was accepted")
	}
}

func TestMakeBrewfile(t *testing.T) {
	data := store.UserData{Tags: map[string][]string{"formula:jq": {"Dev"}, "cask:mead": {"dev"}, "formula:wget": {"net"}}}
	if got, want := makeBrewfile(brewfilePkgs, data, ""), "tap \"dakilloth/mead\"\nbrew \"jq\"\nbrew \"wget\"\ncask \"dakilloth/mead/mead\"\ncask \"firefox\"\n"; got != want {
		t.Errorf("everything =\n%s", got)
	}
	if got, want := makeBrewfile(brewfilePkgs, data, " dev "), "tap \"dakilloth/mead\"\nbrew \"jq\"\ncask \"dakilloth/mead/mead\"\n"; got != want {
		t.Errorf("tagged dev =\n%s", got)
	}
	if got := makeBrewfile(brewfilePkgs, data, "nothing"); got != "" {
		t.Errorf("unknown tag = %q", got)
	}
}

func TestRealDescribeMoveBundle(t *testing.T) {
	r := &Real{}
	dir := t.TempDir()
	b := move.Bundle{
		Manifest: move.NewManifest("3.0.0", "arm64", true),
		Brewfile: "tap \"a/b\"\nbrew \"wget\"\ncask \"firefox\"\nmas \"Things\", id: 1\n",
		Data:     move.Data{Notes: map[string]string{"formula:wget": "secret note"}, Tags: map[string][]string{"formula:wget": {"private-tag"}}},
	}
	file := filepath.Join(dir, "mead-move.zip")
	if err := move.WriteFile(file, b); err != nil {
		t.Fatal(err)
	}
	got, err := r.DescribeMoveBundle(context.Background(), file)
	if err != nil || len(got.Formulae) != 1 || len(got.Casks) != 1 || len(got.Taps) != 1 || len(got.Other) != 1 || got.Notes != 1 || got.Tagged != 1 {
		t.Fatalf("got %+v, %v", got, err)
	}
	raw, _ := json.Marshal(got)
	if strings.Contains(string(raw), "secret note") || strings.Contains(string(raw), "private-tag") {
		t.Errorf("the notes or tags leaked: %s", raw)
	}
	bad := filepath.Join(dir, "bad.zip")
	_ = os.WriteFile(bad, []byte("nope"), 0o600)
	notZip := filepath.Join(dir, "notes.txt")
	_ = os.WriteFile(notZip, []byte("brew \"wget\""), 0o600)
	for name, path := range map[string]string{"relative": "mead-move.zip", "not a zip name": notZip, "damaged": bad, "missing": filepath.Join(dir, "none.zip"), "folder": dir + ".zip"} {
		if _, err := r.DescribeMoveBundle(context.Background(), path); err == nil {
			t.Errorf("%s: was read", name)
		}
	}
}
