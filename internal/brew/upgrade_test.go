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
		greedy  Greedy
		appDir  string
		want    [][]string
	}{
		"nothing snoozed":                       {want: [][]string{{"upgrade"}}},
		"nothing snoozed, greedy, app folder":   {greedy: Greedy{AutoUpdates: true, Latest: true}, appDir: "/Apps", want: [][]string{{"upgrade", "--greedy-auto-updates", "--greedy-latest", "--appdir=/Apps"}}},
		"nothing snoozed, only auto-updating":   {greedy: Greedy{AutoUpdates: true}, want: [][]string{{"upgrade", "--greedy-auto-updates"}}},
		"nothing snoozed, only latest":          {greedy: Greedy{Latest: true}, want: [][]string{{"upgrade", "--greedy-latest"}}},
		"snoozed package that isn't outdated":   {snoozed: []string{"zsh"}, want: [][]string{{"upgrade"}}},
		"formula snoozed, cask of same name":    {snoozed: []string{"git"}, want: [][]string{{"upgrade", "--formula", "node"}, {"upgrade", "--cask", "docker", "git"}}},
		"cask snoozed, greedy, app folder":      {snoozed: []string{"cask:docker"}, greedy: Greedy{Latest: true}, appDir: "/Apps", want: [][]string{{"upgrade", "--formula", "git", "node"}, {"upgrade", "--cask", "--greedy-latest", "--appdir=/Apps", "git"}}},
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

func TestGreedyFlags(t *testing.T) {
	for name, tc := range map[string]struct {
		g    Greedy
		want []string
	}{
		"neither":      {Greedy{}, nil},
		"auto-updates": {Greedy{AutoUpdates: true}, []string{"--greedy-auto-updates"}},
		"latest":       {Greedy{Latest: true}, []string{"--greedy-latest"}},
		"both":         {Greedy{AutoUpdates: true, Latest: true}, []string{"--greedy-auto-updates", "--greedy-latest"}},
	} {
		t.Run(name, func(t *testing.T) {
			if got := tc.g.Flags(); !reflect.DeepEqual(got, tc.want) {
				t.Errorf("Flags() = %v, want %v", got, tc.want)
			}
		})
	}
}
