package brew

import (
	"slices"
	"testing"
)

func TestDoctorWarnings(t *testing.T) {
	got := doctorWarnings("Please note that these warnings are just used to help\nthe maintainers. Thanks!\n\nWarning: Some taps clash:\n  a/b/c\n\nUse full names.\n\nWarning: Unlinked kegs:\n  jq\n")
	if want := []string{"Some taps clash:\n  a/b/c\n\nUse full names.", "Unlinked kegs:\n  jq"}; !slices.Equal(got, want) {
		t.Errorf("got %q", got)
	}
	for _, out := range []string{"", "Your system is ready to brew.\n", "Error: something else"} {
		if got := doctorWarnings(out); len(got) != 0 {
			t.Errorf("%q gave %q", out, got)
		}
	}
}

func TestInstalledAt(t *testing.T) {
	f := formulaToPackage(map[string]any{"name": "jq", "installed": []any{map[string]any{"version": "1.7", "time": 5.0}, map[string]any{"version": "1.8", "time": 1797803532.0}}})
	c := caskToPackage(map[string]any{"token": "alfred", "installed": "5.8", "installed_time": 1790431807.0})
	none := caskToPackage(map[string]any{"token": "x", "installed": "1", "installed_time": nil})
	if f.InstalledAt != 1797803532 || c.InstalledAt != 1790431807 || none.InstalledAt != 0 {
		t.Errorf("got %d, %d, %d", f.InstalledAt, c.InstalledAt, none.InstalledAt)
	}
}
