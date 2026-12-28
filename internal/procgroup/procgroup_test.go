//go:build !windows

package procgroup

import (
	"bytes"
	"context"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// A shell that leaves a background process holding stdout open must not make
// Run wait for that process.
func TestBoundStopsOnTimeout(t *testing.T) {
	run := func(bound bool) (time.Duration, string) {
		ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
		defer cancel()
		cmd := exec.CommandContext(ctx, "/bin/sh", "-c", "(sleep 3 &); printf hi; sleep 3")
		var out bytes.Buffer
		cmd.Stdout = &out
		if bound {
			Bound(cmd, 200*time.Millisecond)
		}
		start := time.Now()
		_ = cmd.Run()
		return time.Since(start), out.String()
	}
	if took, _ := run(false); took < 2500*time.Millisecond {
		t.Skipf("this system stops the unbounded command in %v, so the test shows nothing", took)
	}
	took, out := run(true)
	if took > 2*time.Second {
		t.Errorf("bound command took %v", took)
	}
	if !strings.Contains(out, "hi") {
		t.Errorf("output = %q", out)
	}
}
