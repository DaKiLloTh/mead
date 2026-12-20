package app

import "testing"

func TestCheckTapURLReasons(t *testing.T) {
	for address, want := range map[string]string{
		"https://gitlab.com/acme/tools.git": "",
		"ext::sh -c whoami":                 "invalid",
		"https://me:secret@example.com/":    "password",
	} {
		if got := (&App{}).CheckTapURL(address); got != want {
			t.Errorf("%s: got %q, want %q", address, got, want)
		}
	}
}
