package brew

import "testing"

func TestCleanupFreed(t *testing.T) {
	out := "Would remove: /opt/homebrew/var/homebrew/tmp/.cellar/libxi (85 files, 707.9KB)\n==> This operation would free approximately 208.1MB of disk space.\n"
	if got := cleanupFreed(out); got != "208.1MB" {
		t.Errorf("got %q", got)
	}
	if got := cleanupFreed(""); got != "" {
		t.Errorf("nothing to clean gave %q", got)
	}
}
