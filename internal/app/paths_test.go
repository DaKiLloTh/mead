package app

import "testing"

func TestInstallDir(t *testing.T) {
	if got := installDir("/brew", "jq", false, "1.8.1"); got != "/brew/Cellar/jq/1.8.1" {
		t.Errorf("formula: got %q", got)
	}
	if got := installDir("/brew", "codex", true, "1.0"); got != "/brew/Caskroom/codex" {
		t.Errorf("cask: got %q", got)
	}
}

func TestAbbreviateHome(t *testing.T) {
	cases := []struct{ path, home, want string }{
		{"/home/dan/.config/mead/store.json", "/home/dan", "~/.config/mead/store.json"},
		{"/srv/config/store.json", "/home/dan", "/srv/config/store.json"},
		{"/home/daniel/store.json", "/home/dan", "/home/daniel/store.json"},
		{"/home/dan/store.json", "", "/home/dan/store.json"},
	}
	for _, c := range cases {
		if got := abbreviateHome(c.path, c.home); got != c.want {
			t.Errorf("abbreviateHome(%q, %q) = %q, want %q", c.path, c.home, got, c.want)
		}
	}
}
