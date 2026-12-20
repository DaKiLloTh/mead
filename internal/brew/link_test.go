package brew

import (
	"slices"
	"testing"
)

func TestParseLinkPreview(t *testing.T) {
	advice := "\nIf you need to have this software first in your PATH instead consider running:\n" +
		"  printf '%s\\n' export\\ PATH\\=/opt/homebrew/opt/rustup/bin:\\$PATH >> ~/.zshrc\n"
	for name, tc := range map[string]struct {
		out  string
		want []string
	}{
		"nothing in the way":          {"Would remove:\n", nil},
		"nothing in the way, advice":  {"Would remove:\n" + advice, nil},
		"already linked":              {"To relink, run:\n  brew unlink node && brew link node\n", nil},
		"no output":                   {"", nil},
		"files, symlinks, and advice": {"Would remove:\n/opt/homebrew/bin/node\n/opt/homebrew/bin/npm -> /opt/homebrew/lib/npm\n" + advice, []string{"/opt/homebrew/bin/node", "/opt/homebrew/bin/npm -> /opt/homebrew/lib/npm"}},
	} {
		t.Run(name, func(t *testing.T) {
			got := parseLinkPreview(tc.out)
			// The frontend needs a list, so never nil.
			if got == nil || !slices.Equal(got, tc.want) {
				t.Errorf("got %#v, want %v", got, tc.want)
			}
		})
	}
}

func TestKegOnlyByMacOS(t *testing.T) {
	for reason, want := range map[string]bool{
		":provided_by_macos":     true,
		":shadowed_by_macos":     true,
		":versioned_formula":     false,
		"it conflicts with rust": false,
	} {
		f := map[string]any{"name": "x", "keg_only": true, "keg_only_reason": map[string]any{"reason": reason}}
		if p := formulaToPackage(f); p.KegOnlyByMacOS != want {
			t.Errorf("%s: got %v", reason, p.KegOnlyByMacOS)
		}
	}
	if formulaToPackage(map[string]any{"name": "x", "keg_only_reason": nil}).KegOnlyByMacOS {
		t.Error("no reason: got true")
	}
}
