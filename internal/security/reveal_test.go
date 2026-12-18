package security

import (
	"context"
	"path/filepath"
	"testing"
)

func TestRevealPath_RejectsMissingPaths(t *testing.T) {
	for _, p := range []string{"", filepath.Join(t.TempDir(), "gone")} {
		if err := RevealPath(context.Background(), p); err == nil {
			t.Errorf("RevealPath(%q) should fail", p)
		}
	}
}
