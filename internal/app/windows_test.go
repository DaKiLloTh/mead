package app

import "testing"

func TestPageURLKeepsTheAddressSettingsWereSavedUnder(t *testing.T) {
	if got := PageURL("", nil); got != "wails://wails/" {
		t.Errorf("PageURL() = %q, so settings saved by mead 2.4 would be lost", got)
	}
	if got := PageURL("http://localhost:9245", nil); got != "/" {
		t.Errorf("PageURL() in dev = %q, want /", got)
	}
}

func TestPackageWindow(t *testing.T) {
	if got, want := PageURL("", packageQuery("gcc@14", false)), "wails://wails/?name=gcc%4014&window=package"; got != want {
		t.Errorf("formula URL = %q, want %q", got, want)
	}
	if got, want := PageURL("", packageQuery("a/b/c", true)), "wails://wails/?cask=1&name=a%2Fb%2Fc&window=package"; got != want {
		t.Errorf("cask URL = %q, want %q", got, want)
	}
	if packageWindow("docker", true) == packageWindow("docker", false) {
		t.Error("a formula and a cask with the same name share a window")
	}
}
