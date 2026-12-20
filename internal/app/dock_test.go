package app

import "testing"

func TestUpdateBadge(t *testing.T) {
	for count, want := range map[int]string{-1: "", 0: "", 1: "1", 3: "3", 120: "120"} {
		if got := updateBadge(count); got != want {
			t.Errorf("updateBadge(%d) = %q, want %q", count, got, want)
		}
	}
}
