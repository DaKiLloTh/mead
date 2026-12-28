package brew

import (
	"context"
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

// managerFlags are the extensions `brew bundle dump` asks about when it isn't
// told to leave them out. Each one runs another tool.
var managerFlags = []string{"vscode", "go", "cargo", "uv", "flatpak", "winget", "krew", "npm"}

func TestBundleReadArgsLeavesOutOtherManagers(t *testing.T) {
	got := BundleReadArgs()
	for _, f := range managerFlags {
		if !slices.Contains(got, "--no-"+f) {
			t.Errorf("%q is missing from %q", "--no-"+f, got)
		}
	}
	for _, keep := range []string{"--no-mas", "--no-formula", "--no-cask", "--no-tap"} {
		if slices.Contains(got, keep) {
			t.Errorf("%q should not be left out: %q", keep, got)
		}
	}
	if got[0] != "bundle" || got[1] != "dump" || !slices.Contains(got, "--file=-") {
		t.Errorf("got %q", got)
	}
}

func TestBundleReadArgsWithout(t *testing.T) {
	got, err := BundleReadArgsWithout([]string{"mas", "cargo"})
	if err != nil || !slices.Contains(got, "--no-mas") || len(slices.DeleteFunc(slices.Clone(got), func(a string) bool { return a != "--no-cargo" })) != 1 {
		t.Errorf("got %q, %v", got, err)
	}
	if _, err := BundleReadArgsWithout([]string{"bogus"}); err == nil {
		t.Error("want an error for an unknown type")
	}
}

// A brew that records which package managers a dump would have run. mas is
// allowed; every other one fails the read.
func TestReadBrewfileNeverRunsOtherManagers(t *testing.T) {
	fakeBrewScript(t, `case "$*" in "bundle dump"*) ;; *) echo "unexpected: $*" >&2; exit 1;; esac
for m in vscode go cargo uv flatpak winget krew npm; do
  case " $* " in *" --no-$m "*) ;; *) echo "would run $m" >&2; exit 1;; esac
done
echo 'tap "a/b"'
echo 'brew "git"'
`)
	out, err := ReadBrewfile(context.Background())
	if err != nil || out != "tap \"a/b\"\nbrew \"git\"\n" {
		t.Errorf("out = %q, err = %v", out, err)
	}
	// The user's own export still asks for everything unless they untick it.
	args, _ := BundleDumpArgs(nil)
	if slices.Contains(args, "--no-cargo") {
		t.Error("an export the user chose should keep every type")
	}
}
