//go:build realbrew

package brew

import (
	"context"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// TestVersionInstallForReal runs the same steps as the Install an older
// version panel against a real Homebrew, so it changes that Homebrew: it's
// for a throwaway machine such as a CI runner. It passed on a GitHub macOS 15
// runner in December 2026: the history took 3.5 minutes, the build 39 s.
//
//	go test -tags realbrew -run ForReal -timeout 60m ./internal/brew
func TestVersionInstallForReal(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Minute)
	defer cancel()
	run := func(args ...string) string {
		t.Helper()
		start := time.Now()
		out, err := RunBrew(ctx, args...)
		t.Logf("brew %s: %s", strings.Join(args, " "), time.Since(start).Round(time.Second))
		if err != nil {
			t.Fatalf("brew %v: %v\n%s", args, err, out)
		}
		return out
	}
	if tapped, err := CoreTapped(ctx); err != nil || tapped {
		t.Skipf("homebrew/core is already tapped (%v), so this wouldn't test fetching it", err)
	}

	run(CoreTapArgs...)
	if tapped, err := CoreTapped(ctx); err != nil || !tapped {
		t.Fatalf("after tapping, CoreTapped = %v, %v", tapped, err)
	}

	args, err := VersionInstallArgs("hello", "2.12.1")
	if err != nil {
		t.Fatal(err)
	}
	run(args...)
	prefix := strings.TrimSpace(run("--prefix", "hello@2.12.1"))
	version, err := exec.Command(prefix+"/bin/hello", "--version").Output()
	if err != nil || !strings.Contains(string(version), "2.12.1") {
		t.Fatalf("hello --version = %q, %v", version, err)
	}

	run(CoreUntapArgs...)
	if tapped, _ := CoreTapped(ctx); tapped {
		t.Error("homebrew/core is still tapped")
	}
	if !strings.Contains(run("list", "--versions"), "hello@2.12.1 2.12.1") {
		t.Error("removing the history removed the old version too")
	}
}
