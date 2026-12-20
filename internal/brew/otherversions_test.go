package brew

import (
	"slices"
	"testing"
)

func TestOtherVersions(t *testing.T) {
	node := formulaToPackage(map[string]any{"name": "node", "versioned_formulae": []any{"node@24", "node@22"}})
	if want := []string{"node@24", "node@22"}; !slices.Equal(node.OtherVersions, want) {
		t.Errorf("got %q, want %q", node.OtherVersions, want)
	}
	// The frontend needs a list even when there's nothing in it.
	for _, p := range []BrewPackage{formulaToPackage(map[string]any{"name": "jq"}), caskToPackage(map[string]any{"token": "firefox"})} {
		if p.OtherVersions == nil || len(p.OtherVersions) != 0 {
			t.Errorf("got %#v, want an empty list", p.OtherVersions)
		}
	}
}
