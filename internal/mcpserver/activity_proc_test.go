package mcpserver

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"unicode/utf8"
)

// TestMain lets the tests start copies of this test program that only write to
// the activity log, as several `mead --mcp` processes do.
func TestMain(m *testing.M) {
	if path := os.Getenv("MEAD_TEST_ACTIVITY_LOG"); path != "" {
		who := os.Getenv("MEAD_TEST_ACTIVITY_WHO")
		for i := 0; i < 60; i++ {
			if err := RecordActivity(path, Activity{Tool: fmt.Sprintf("%s-%d", who, i), Outcome: Answered}); err != nil {
				fmt.Fprintln(os.Stderr, err)
				os.Exit(1)
			}
		}
		return
	}
	os.Exit(m.Run())
}

func TestActivityLogSurvivesSeveralProcessesWriting(t *testing.T) {
	path := filepath.Join(t.TempDir(), "mead", "assistant-activity.jsonl")
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for _, who := range []string{"a", "b", "c", "d"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			cmd := exec.Command(exe)
			cmd.Env = append(os.Environ(), "MEAD_TEST_ACTIVITY_LOG="+path, "MEAD_TEST_ACTIVITY_WHO="+who)
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Errorf("writer %s: %v %s", who, err, out)
			}
		}()
	}
	wg.Wait()
	got := ReadActivity(path)
	if len(got) != 240 {
		t.Fatalf("%d lines kept of 240 written", len(got))
	}
	seen := map[string]bool{}
	for _, a := range got {
		seen[a.Tool] = true
	}
	if len(seen) != 240 {
		t.Errorf("%d distinct lines", len(seen))
	}
	// Nothing but the log and its lock is left behind.
	entries, _ := os.ReadDir(filepath.Dir(path))
	for _, e := range entries {
		if strings.Contains(e.Name(), ".tmp-") {
			t.Errorf("left %s", e.Name())
		}
	}
}

func TestAskedTextCutsOnACharacter(t *testing.T) {
	got := askedText(map[string]string{"name": strings.Repeat("é", 400)})
	if !utf8.ValidString(got) || !strings.HasSuffix(got, "…") {
		t.Errorf("askedText = %q", got)
	}
}

func TestClearActivityRemovesTheLog(t *testing.T) {
	path := filepath.Join(t.TempDir(), "log.jsonl")
	if err := RecordActivity(path, Activity{Tool: "search"}); err != nil {
		t.Fatal(err)
	}
	if err := ClearActivity(path); err != nil {
		t.Fatal(err)
	}
	if got := ReadActivity(path); len(got) != 0 {
		t.Errorf("log = %v", got)
	}
}
