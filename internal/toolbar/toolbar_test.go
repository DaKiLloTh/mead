package toolbar

import "testing"

func TestButtonEvent(t *testing.T) {
	for b, want := range map[Button]string{
		Search:     "toolbar:search",
		Update:     "toolbar:update",
		Button(99): "",
	} {
		if got := b.Event(); got != want {
			t.Errorf("Button(%d).Event() = %q, want %q", b, got, want)
		}
	}
}
