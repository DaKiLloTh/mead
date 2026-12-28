package jobs

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"mead/internal/redact"
)

// Made-up tokens, never real ones.
const (
	savedToken = "ghp_" + "Saved1Saved1Saved1Saved1Saved1Sav"
	otherToken = "github_pat_" + "11Other0Other0Other0Other0_Other0"
)

// A saved token goes to brew in its environment, and brew can print it (a
// failed download, a verbose line). It must not reach the job console, the
// job log an assistant reads, or the failure message.
func TestATokenInTheEnvironmentNeverReachesTheConsoleOrTheLog(t *testing.T) {
	redact.SetSecret(savedToken)
	t.Cleanup(func() { redact.SetSecret("") })

	dir := t.TempDir()
	script := `#!/bin/sh
echo "==> Fetching with $HOMEBREW_GITHUB_API_TOKEN"
echo "curl: (22) 403 using Authorization: Bearer $HOMEBREW_GITHUB_API_TOKEN" >&2
echo "stray token ` + otherToken + ` in a line"
echo "HOMEBREW_GITHUB_API_TOKEN=$HOMEBREW_GITHUB_API_TOKEN"
exit 1
`
	if err := os.WriteFile(filepath.Join(dir, "brew"), []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	rec := &recorder{}
	log := NewLog()
	jm := NewManagerWithTools(
		func() (string, error) { return filepath.Join(dir, "brew"), nil },
		func() (string, error) { return "", os.ErrNotExist },
		func(name string, data ...any) { log.Record(name, data...); rec.emit(name, data...) })
	jm.Start("Upgrade thing", "upgrade", "thing")
	waitFor(t, "the job to finish", func() bool { _, d := rec.events(); return len(d) == 1 })

	rec.mu.Lock()
	var seen []string
	for _, o := range rec.outputs {
		seen = append(seen, o.Line)
	}
	seen = append(seen, rec.dones[0].Error)
	rec.mu.Unlock()
	entry := log.Recent(1)[0]
	seen = append(seen, entry.Output...)
	seen = append(seen, entry.Error)

	all := strings.Join(seen, "\n")
	for _, secret := range []string{savedToken, otherToken, savedToken[:12]} {
		if strings.Contains(all, secret) {
			t.Errorf("a token reached the console or the log:\n%s", all)
		}
	}
	if !strings.Contains(all, "Fetching with") || !strings.Contains(all, "Authorization:") {
		t.Errorf("the rest of the output should stay readable:\n%s", all)
	}
	if entry.Command != "brew upgrade thing" {
		t.Errorf("the log should keep the command, got %q", entry.Command)
	}
	if len(entry.Output) != 4 {
		t.Errorf("log output: %v", entry.Output)
	}
}
