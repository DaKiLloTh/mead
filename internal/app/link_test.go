package app

import "testing"

func TestLinkCommand(t *testing.T) {
	good := map[string]string{
		"mead://updates":                   "link:updates",
		"mead://search?q=wget":             "link:search:wget",
		"mead://package/wget":              "link:package::wget",
		"mead://install/firefox?type=cask": "link:install:cask:firefox",
	}
	for raw, want := range good {
		if got, ok := linkCommand(raw); !ok || got != want {
			t.Errorf("%q: got %q, %v, want %q", raw, got, ok, want)
		}
	}
	// Anything else is dropped before it reaches a window, and so is anything
	// that would be a command of the menu bar's own.
	for _, raw := range []string{"", "mead://quit", "mead://upgradeAll", "refresh", "mead://install/--force", "mead://package/someone/tap/thing", "mead://install/someone%2Ftap%2Fthing?type=cask", "https://example.com"} {
		if got, ok := linkCommand(raw); ok {
			t.Errorf("%q should be dropped, got %q", raw, got)
		}
	}
}
