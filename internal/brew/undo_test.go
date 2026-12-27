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

func TestParseVersionsByName(t *testing.T) {
	out := "jq 1.7 1.8\nwget 1.25.0\nnode\n\ngit 2.50.0_1\n"
	want := map[string]string{"jq": "1.8", "wget": "1.25.0", "git": "2.50.0_1"}
	if got := ParseVersionsByName(out); !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
	if got := ParseVersionsByName(""); len(got) != 0 {
		t.Errorf("got %v", got)
	}
}

func TestInstalledVersionsRejectsBadName(t *testing.T) {
	if _, err := InstalledVersions(t.Context(), []string{"jq", "--evil"}); err == nil {
		t.Error("expected an error for a name that looks like a flag")
	}
}
