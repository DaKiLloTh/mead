package installpreview

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"
)

// TestRealPreview asks this Mac's Homebrew and the internet, read-only. It
// only runs when MEAD_REAL_PREVIEW is set, because it needs the network.
func TestRealPreview(t *testing.T) {
	if os.Getenv("MEAD_REAL_PREVIEW") == "" {
		t.Skip("set MEAD_REAL_PREVIEW=1 to ask the real Homebrew and the internet")
	}
	t.Setenv("HOMEBREW_NO_AUTO_UPDATE", "1")
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	var targets []Target
	if err := json.Unmarshal([]byte(os.Getenv("MEAD_REAL_PREVIEW")), &targets); err != nil {
		targets = []Target{{Name: "zbar"}, {Name: "firefox", IsCask: true}}
	}
	start := time.Now()
	pv, err := New(nil).Preview(ctx, targets, Options{Vulns: true})
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.MarshalIndent(pv, "", " ")
	t.Logf("%s\n%s", time.Since(start), b)
}
