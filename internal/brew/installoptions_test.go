package brew

import (
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestOptionsForMatchesTheKind(t *testing.T) {
	ids := func(command string, cask bool) []string {
		out := []string{}
		for _, o := range OptionsFor(command, cask) {
			out = append(out, o.ID)
		}
		return out
	}
	cases := []struct {
		command string
		cask    bool
		want    []string
	}{
		{"install", false, []string{"build-from-source", "head", "force-bottle", "skip-link", "only-dependencies", "ignore-dependencies", "keep-tmp", "overwrite", "force", "verbose"}},
		{"install", true, []string{"force", "adopt", "skip-cask-deps", "verbose"}},
		{"reinstall", false, []string{"build-from-source", "force-bottle", "keep-tmp", "force", "verbose"}},
		{"reinstall", true, []string{"adopt", "skip-cask-deps", "verbose"}},
		{"upgrade", false, []string{}},
		{"uninstall", true, []string{}},
	}
	for _, c := range cases {
		if got := ids(c.command, c.cask); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s cask=%v: got %v, want %v", c.command, c.cask, got, c.want)
		}
	}
}

func TestOptionsAreFlagsBrewKnows(t *testing.T) {
	for _, r := range installOptions {
		if !strings.HasPrefix(r.Flag, "--") || strings.ContainsAny(r.Flag, " =") {
			t.Errorf("%s: %q is not a plain long flag", r.ID, r.Flag)
		}
		if strings.ToLower(strings.TrimPrefix(r.Flag, "--")) != strings.ToLower(r.ID) {
			t.Errorf("%s: id and flag disagree: %q", r.ID, r.Flag)
		}
	}
	// Things that must never be offered: --debug opens an interactive shell
	// a job can't answer, and --no-quarantine no longer exists.
	for _, banned := range []string{"debug", "no-quarantine", "interactive", "git", "zap", "cc", "appdir", "dry-run"} {
		for _, r := range installOptions {
			if r.ID == banned {
				t.Errorf("%s must not be an option", banned)
			}
		}
	}
}

func TestOptionFlags(t *testing.T) {
	flags, err := OptionFlags("install", false, []string{"verbose", "build_from_source", "--HEAD", "build-from-source"})
	if err != nil {
		t.Fatal(err)
	}
	// Fixed order, no repeats, however they were asked for.
	if want := []string{"--build-from-source", "--HEAD", "--verbose"}; !reflect.DeepEqual(flags, want) {
		t.Errorf("got %v, want %v", flags, want)
	}
	if flags, err := OptionFlags("install", false, nil); flags != nil || err != nil {
		t.Errorf("none: %v %v", flags, err)
	}
}

func TestOptionFlagsRefuse(t *testing.T) {
	cases := []struct {
		command string
		cask    bool
		ids     []string
		want    string
	}{
		{"install", false, []string{"rm -rf"}, "unknown option"},
		{"install", false, []string{"debug"}, "unknown option"},
		{"install", false, []string{"--cc=evil"}, "unknown option"},
		{"install", true, []string{"build-from-source"}, "doesn't apply to install a cask"},
		{"install", false, []string{"adopt"}, "doesn't apply to install a formula"},
		{"reinstall", false, []string{"head"}, "doesn't apply to reinstall"},
		{"reinstall", false, []string{"ignore-dependencies"}, "doesn't apply"},
		{"install", false, []string{"build-from-source", "force-bottle"}, "can't be used together"},
		{"install", false, []string{"head", "force-bottle"}, "can't be used together"},
		{"install", true, []string{"force", "adopt"}, "can't be used together"},
		{"install", false, []string{"only-dependencies", "ignore-dependencies"}, "can't be used together"},
		{"upgrade", false, []string{"verbose"}, "takes no options"},
	}
	for _, c := range cases {
		_, err := OptionFlags(c.command, c.cask, c.ids)
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s %v: got %v, want error with %q", c.command, c.ids, err, c.want)
		}
	}
}

func TestCleanOptionIDs(t *testing.T) {
	got, err := CleanOptionIDs("install", false, []string{"verbose", "BUILD_FROM_SOURCE", "verbose"})
	if err != nil || !reflect.DeepEqual(got, []string{"build-from-source", "verbose"}) {
		t.Errorf("got %v, %v", got, err)
	}
	if got, err := CleanOptionIDs("install", false, nil); got != nil || err != nil {
		t.Errorf("none: %v %v", got, err)
	}
	if _, err := CleanOptionIDs("install", false, []string{"nope"}); err == nil {
		t.Error("an unknown option was kept")
	}
}

func TestCommandLine(t *testing.T) {
	cases := []struct {
		args []string
		want string
	}{
		{[]string{"install", "wget"}, "brew install wget"},
		{[]string{"install", "--cask", "--appdir=/Applications", "firefox"}, "brew install --cask --appdir=/Applications firefox"},
		{[]string{"install", "--cask", "--appdir=/My Apps", "x"}, "brew install --cask '--appdir=/My Apps' x"},
		{[]string{"install", "it's"}, `brew install 'it'\''s'`},
	}
	for _, c := range cases {
		if got := CommandLine(c.args); got != c.want {
			t.Errorf("got %q, want %q", got, c.want)
		}
	}
}

func TestOptionsNameWhatTheyConflictWith(t *testing.T) {
	byID := map[string]InstallOption{}
	for _, o := range OptionsFor("install", false) {
		byID[o.ID] = o
	}
	if got := byID["build-from-source"].Conflicts; !reflect.DeepEqual(got, []string{"force-bottle"}) {
		t.Errorf("build-from-source conflicts = %v", got)
	}
	if got := byID["force-bottle"].Conflicts; !reflect.DeepEqual(got, []string{"build-from-source", "head"}) {
		t.Errorf("force-bottle conflicts = %v", got)
	}
	// Every conflict is symmetrical and offered with it.
	for id, o := range byID {
		for _, c := range o.Conflicts {
			if !slices.Contains(byID[c].Conflicts, id) {
				t.Errorf("%s conflicts with %s but not the other way", id, c)
			}
			if _, err := OptionFlags("install", false, []string{id, c}); err == nil {
				t.Errorf("%s and %s are listed as conflicting but were accepted", id, c)
			}
		}
	}
}
