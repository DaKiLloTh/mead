package brew

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Search text that starts with "-" must reach brew as text, not as an option
// such as --repology or --open.
func TestSearchEndsOptionsBeforeTheText(t *testing.T) {
	log := filepath.Join(t.TempDir(), "args")
	fakeBrewScript(t, `echo "$@" >> `+log+`
case "$*" in *"-- --repology"*) echo wget;; esac
`)
	if _, err := Search(context.Background(), "--repology", false); err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(log)
	lines := strings.Split(strings.TrimSpace(string(raw)), "\n")
	var searches []string
	for _, l := range lines {
		if strings.HasPrefix(l, "search ") {
			searches = append(searches, l)
		}
	}
	if len(searches) != 2 {
		t.Fatalf("brew calls = %q", lines)
	}
	for _, l := range searches {
		if !strings.HasSuffix(l, "-- --repology") {
			t.Errorf("search call %q doesn't end options before the text", l)
		}
	}
	_ = lines
}
