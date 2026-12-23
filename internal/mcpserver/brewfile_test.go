package mcpserver

import (
	"reflect"
	"strings"
	"testing"

	"mead/internal/brew"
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
