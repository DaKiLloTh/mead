package brew

import (
	"reflect"
	"slices"
	"testing"
)

func TestDoctorWarnings(t *testing.T) {
	got := doctorWarnings("Please note that these warnings are just used to help\nthe maintainers. Thanks!\n\nWarning: Some taps clash:\n  a/b/c\n\nUse full names.\n\nWarning: Unlinked kegs:\n  jq\n")
	if want := []string{"Some taps clash:\n  a/b/c\n\nUse full names.", "Unlinked kegs:\n  jq"}; !slices.Equal(got, want) {
		t.Errorf("got %q", got)
	}
	for _, out := range []string{"", "Your system is ready to brew.\n", "Error: something else"} {
		if got := doctorWarnings(out); len(got) != 0 {
			t.Errorf("%q gave %q", out, got)
		}
	}
}

func TestInstalledAt(t *testing.T) {
	f := formulaToPackage(map[string]any{"name": "jq", "installed": []any{map[string]any{"version": "1.7", "time": 5.0}, map[string]any{"version": "1.8", "time": 1797803532.0}}})
	c := caskToPackage(map[string]any{"token": "alfred", "installed": "5.8", "installed_time": 1790431807.0})
	none := caskToPackage(map[string]any{"token": "x", "installed": "1", "installed_time": nil})
	if f.InstalledAt != 1797803532 || c.InstalledAt != 1790431807 || none.InstalledAt != 0 {
		t.Errorf("got %d, %d, %d", f.InstalledAt, c.InstalledAt, none.InstalledAt)
	}
}

// These are the texts Homebrew's doctor checks print, taken from its
// Library/Homebrew/diagnostic.rb and extend/os/mac/diagnostic.rb (7.0.22).
func TestParseDoctor(t *testing.T) {
	cases := []struct {
		name, text, check string
		fix               *DoctorFix
	}{
		{"unlinked", "Some kegs in your Cellar are not linked.\nFormulae that depend on them will fail to build or run.\n\nRun `brew link` on these:\n  jq\n  wget\n\n`brew link` cannot be run on these while their conflicts are linked:\n  python@3.12 (conflicts with python@3.13)", "check_for_unlinked_but_not_keg_only", &DoctorFix{Kind: "link", Names: []string{"jq", "wget"}}},
		{"unlinked all conflicts", "Some kegs in your Cellar are not linked.\nFormulae that depend on them will fail to build or run.\n\n`brew link` cannot be run on these while their conflicts are linked:\n  a (conflicts with b)", "check_for_unlinked_but_not_keg_only", nil},
		{"unlinked odd name", "Some kegs in your Cellar are not linked.\n\nRun `brew link` on these:\n  ; rm -rf", "check_for_unlinked_but_not_keg_only", nil},
		{"broken symlinks", "Broken symlinks were found:\n  /opt/homebrew/lib/x.dylib\n\nRemove them with `brew cleanup`", "check_for_broken_symlinks", &DoctorFix{Kind: "cleanup"}},
		{"path bin", "Homebrew's \"bin\" was not found in your PATH.\nConsider setting your PATH for example like so:\n  echo 'export PATH=\"/opt/homebrew/bin:$PATH\"' >> ~/.zshrc", "check_user_path_2", nil},
		{"path sbin", "Homebrew's \"sbin\" was not found in your PATH but you have installed\nformulae that put executables in /opt/homebrew/sbin.", "check_user_path_3", nil},
		{"path order", "/usr/bin occurs before /opt/homebrew/bin in your PATH.\nThis means that system-provided programs will be used instead of those\nprovided by Homebrew.", "check_user_path_1", nil},
		{"shadow", "Another `brew` shadows this Homebrew installation in your PATH:\n  /usr/local/bin/brew", "check_brew_path", nil},
		{"duplicates", "The following formulae have the same name as core formulae:\n  hashicorp/tap/consul-template\n\nTheir taps are in use, so you must use these full names throughout Homebrew.", "check_for_duplicate_formulae", nil},
		{"duplicate casks", "The following casks have the same name as core casks:\n  a/b/c", "check_for_duplicate_formulae", nil},
		{"deprecated", "You should find replacements for the following formulae:\n  foo", "check_deprecated_disabled", nil},
		{"deprecated deps", "The following formulae are installed as dependencies:\n  foo", "check_deprecated_disabled", nil},
		{"missing deps", "Some installed formulae or casks are missing dependencies:\n  foo\n\nYou should `brew install` the missing dependencies:\n  brew install bar", "check_missing_deps", nil},
		{"untrusted", "The following taps are not trusted:\n  a/b\n\nHomebrew is currently ignoring formulae, casks and commands\nfrom these taps because tap trust is required.", "check_untrusted_taps", nil},
		{"master", "The following repositories are on the deprecated \"master\" branch.\nRun `brew update` to migrate to \"main\":\n  a/b", "check_tap_git_branch", nil},
		{"branch", "Some taps are not on the default git origin branch and may not receive updates.\nIf this is a surprise to you, check out the default branch with:", "check_tap_git_branch", nil},
		{"official taps", "You have the following deprecated, official taps tapped:\n  Homebrew/homebrew-x\n\nUntap them with `brew untap`.", "check_deprecated_official_taps", nil},
		{"git status", "You have uncommitted modifications to homebrew/core.\nUncommitted files:\n  M x.rb", "check_git_status", nil},
		{"macos", "You are using macOS 27.\nWe do not provide support for this pre-release version.", "check_for_unsupported_macos", nil},
		{"stray", "Files in /usr/local/lib may affect Homebrew builds. If a build fails,\ncheck which software installed these files.\n\nUnexpected dylibs:\n  a.dylib", "check_for_stray_files", nil},
		{"core tap", "You have an unnecessary local Core tap.\nPlease remove it by running:", "check_for_unnecessary_core_tap", nil},
		{"clt", "Your Command Line Tools (CLT) does not support macOS 27.\nIt is either outdated or was modified.", "check_if_supported_sdk_available", nil},
		{"unknown", "Something new that Homebrew added.", "", nil},
	}
	for _, c := range cases {
		got := ParseDoctor("These warnings help.\n\nWarning: " + c.text + "\n")
		if len(got) != 1 || got[0].Text != c.text || got[0].Check != c.check || !reflect.DeepEqual(got[0].Fix, c.fix) {
			t.Errorf("%s: got %+v", c.name, got)
		}
	}
	if got := ParseDoctor("Your system is ready to brew.\n"); got == nil || len(got) != 0 {
		t.Errorf("clean output gave %#v", got)
	}
	two := ParseDoctor("Warning: Broken symlinks were found:\n  x\n\nWarning: Another `brew` shadows this Homebrew installation in your PATH:\n  y\n")
	if len(two) != 2 || two[0].Check != "check_for_broken_symlinks" || two[1].Check != "check_brew_path" {
		t.Errorf("got %+v", two)
	}
}
