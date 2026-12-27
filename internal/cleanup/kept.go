package cleanup

import (
	"os"
	"strings"

	"mead/internal/brew"
)

// KeptIn answers whether a package is declared in a Brewfile's text, whichever
// tap it's written with (homebrew/core/wget counts as wget).
func KeptIn(brewfile string) func(name string, isCask bool) bool {
	kept := map[string]bool{}
	for _, e := range brew.ParseBrewfile(brewfile) {
		if e.Kind != "brew" && e.Kind != "cask" {
			continue
		}
		name := e.Name
		if i := strings.LastIndex(name, "/"); i >= 0 {
			name = name[i+1:]
		}
		kept[e.Kind+":"+name] = true
	}
	return func(name string, isCask bool) bool { return kept[brew.BrewfileKind(isCask)+":"+name] }
}

// KeptInFile is KeptIn for a file. A missing or unreadable one keeps nothing.
func KeptInFile(path string) func(name string, isCask bool) bool {
	b, _ := os.ReadFile(path)
	return KeptIn(string(b))
}
