package main

import "testing"

func TestStartURLKeepsTheAddressSettingsWereSavedUnder(t *testing.T) {
	if got := startURL(""); got != "wails://wails/" {
		t.Errorf("startURL() = %q, so settings saved by mead 2.4 would be lost", got)
	}
	if got := startURL("http://localhost:9245"); got != "/" {
		t.Errorf("startURL() in dev = %q, want /", got)
	}
}
