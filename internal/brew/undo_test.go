package brew

import (
	"reflect"
	"testing"
)

func TestParseListVersions(t *testing.T) {
	cases := map[string][]string{
		"node 24.1.0\n":          {"24.1.0"},
		"node 24.1.0 25.0.0_1\n": {"24.1.0", "25.0.0_1"},
		"node\n":                 nil,
		"":                       nil,
	}
	for in, want := range cases {
		if got := ParseListVersions(in); !reflect.DeepEqual(got, want) {
			t.Errorf("ParseListVersions(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestInstalledVersionRejectsBadName(t *testing.T) {
	if _, err := InstalledVersion(t.Context(), "--evil"); err == nil {
		t.Error("expected an error for a name that looks like a flag")
	}
}
