package jobs

import "testing"

func TestRunning(t *testing.T) {
	jm := NewManager()
	for i, event := range []string{eventJobStart, eventJobStart, eventJobOutput, eventJobDone, eventJobDone} {
		jm.count(event)
		if want := []int{1, 2, 2, 1, 0}[i]; jm.Running() != want {
			t.Errorf("after %d events = %d, want %d", i+1, jm.Running(), want)
		}
	}
}
