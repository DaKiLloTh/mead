package brew

import (
	"slices"
	"testing"
)

func TestBundleDumpArgs(t *testing.T) {
	got, err := BundleDumpArgs(nil)
	if want := []string{"bundle", "dump", "--force", "--file=-"}; err != nil || !slices.Equal(got, want) {
		t.Errorf("got %q, %v, want %q", got, err, want)
	}
	got, err = BundleDumpArgs([]string{"mas", "vscode"})
	if want := []string{"bundle", "dump", "--force", "--file=-", "--no-mas", "--no-vscode"}; err != nil || !slices.Equal(got, want) {
		t.Errorf("got %q, %v, want %q", got, err, want)
	}
	if _, err := BundleDumpArgs([]string{"mas", "upgrade"}); err == nil {
		t.Error("want an error for an unknown type")
	}
}

func TestBundleInstallArgs(t *testing.T) {
	if got, want := BundleInstallArgs("/a/Brewfile", true), []string{"bundle", "install", "--file=/a/Brewfile"}; !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
	if got, want := BundleInstallArgs("/a/Brewfile", false), []string{"bundle", "install", "--file=/a/Brewfile", "--no-upgrade"}; !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
}
