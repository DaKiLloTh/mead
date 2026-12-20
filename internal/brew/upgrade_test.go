package brew

import (
	"reflect"
	"testing"
)

func TestUpgradeAllCommands(t *testing.T) {
	outdated := []OutdatedPackage{
		{Name: "git"},
		{Name: "node"},
		{Name: "held", Pinned: true},
		{Name: "docker", IsCask: true},
		{Name: "git", IsCask: true},
	}
	snooze := func(keys ...string) func(string, bool) bool {
		return func(name string, isCask bool) bool {
			for _, k := range keys {
				if (k == name && !isCask) || (k == "cask:"+name && isCask) {
					return true
				}
			}
			return false
		}
	}

	for name, tc := range map[string]struct {
		snoozed []string
		greedy  bool
		appDir  string
		want    [][]string
	}{
		"nothing snoozed":                       {want: [][]string{{"upgrade"}}},
		"nothing snoozed, greedy, app folder":   {greedy: true, appDir: "/Apps", want: [][]string{{"upgrade", "--greedy", "--appdir=/Apps"}}},
		"snoozed package that isn't outdated":   {snoozed: []string{"zsh"}, want: [][]string{{"upgrade"}}},
		"formula snoozed, cask of same name":    {snoozed: []string{"git"}, want: [][]string{{"upgrade", "--formula", "node"}, {"upgrade", "--cask", "docker", "git"}}},
		"cask snoozed, greedy, app folder":      {snoozed: []string{"cask:docker"}, greedy: true, appDir: "/Apps", want: [][]string{{"upgrade", "--formula", "git", "node"}, {"upgrade", "--cask", "--greedy", "--appdir=/Apps", "git"}}},
		"only casks left":                       {snoozed: []string{"git", "node"}, want: [][]string{{"upgrade", "--cask", "docker", "git"}}},
		"only formulae left":                    {snoozed: []string{"cask:docker", "cask:git"}, want: [][]string{{"upgrade", "--formula", "git", "node"}}},
		"everything that can upgrade is asleep": {snoozed: []string{"git", "node", "cask:docker", "cask:git"}},
	} {
		t.Run(name, func(t *testing.T) {
			got := UpgradeAllCommands(outdated, snooze(tc.snoozed...), tc.greedy, tc.appDir)
			if !reflect.DeepEqual(got, tc.want) {
				t.Errorf("got %v, want %v", got, tc.want)
			}
		})
	}
}
