//go:build darwin

package security

import (
	"slices"
	"testing"
)

func TestRevealCommand(t *testing.T) {
	cases := []struct {
		path  string
		isDir bool
		want  []string
	}{
		{"/a/b.json", false, []string{"open", "-R", "/a/b.json"}},
		{"/a/dir", true, []string{"open", "-R", "/a/dir"}},
	}
	for _, c := range cases {
		name, args := revealCommand(c.path, c.isDir)
		if got := append([]string{name}, args...); !slices.Equal(got, c.want) {
			t.Errorf("revealCommand(%q, %v) = %v, want %v", c.path, c.isDir, got, c.want)
		}
	}
}
