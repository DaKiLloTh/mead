package system

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDryRunRunCmdSkipsChangingSystemCommands(t *testing.T) {
	dir := t.TempDir()
	marker := filepath.Join(dir, "ran")
	for _, name := range []string{"xattr", "tmutil"} {
		script := "#!/bin/sh\necho x >> '" + marker + "'\n"
		if err := os.WriteFile(filepath.Join(dir, name), []byte(script), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", dir+":"+os.Getenv("PATH"))
	t.Setenv("MEAD_DRY_RUN", "1")

	for _, c := range [][]string{{"xattr", "-d", "com.apple.quarantine", "/x.app"}, {"tmutil", "localsnapshot"}} {
		out, err := RunCmd(context.Background(), c[0], c[1:]...)
		if err != nil || !strings.Contains(out, "dry run: would run "+strings.Join(c, " ")) {
			t.Errorf("%v: out %q err %v", c, out, err)
		}
	}
	if _, err := os.Stat(marker); err == nil {
		t.Fatal("a changing command ran")
	}
	if _, err := RunCmd(context.Background(), "xattr", "/x.app"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(marker); err != nil {
		t.Error("a read only command should run")
	}
}
