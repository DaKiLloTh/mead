package move

import (
	"slices"
	"strings"
	"testing"
	"time"

	"mead/internal/store"
)

func names(items []Item) string {
	var out []string
	for _, i := range items {
		out = append(out, i.Name)
	}
	return strings.Join(out, ",")
}

func baseEnv() Env {
	return Env{
		Arch:      "arm64",
		Installed: map[string]bool{"formula:wget": true},
		Tapped:    map[string]bool{"homebrew/bundle": true},
		Avail:     map[string]Avail{},
		Mine:      store.UserData{Favorites: map[string]bool{}, Tags: map[string][]string{}, Notes: map[string]string{}, Snoozed: map[string]string{}},
	}
}

func TestPlanSortsPackages(t *testing.T) {
	b := sample()
	env := baseEnv()
	env.Avail = map[string]Avail{
		"cask:firefox":          {NeedsArch: "x86_64"},
		"formula:postgresql@17": {Missing: true},
		"cask:font-fira-code":   {Disabled: true},
	}
	p := NewPlan(&b, env)
	if names(p.Present) != "wget" {
		t.Errorf("present = %v", p.Present)
	}
	if names(p.Install) != "hashicorp/tap/terraform" || p.Install[0].Tap != "hashicorp/tap" {
		t.Errorf("install = %+v", p.Install)
	}
	reasons := map[string]string{}
	for _, s := range p.Skipped {
		reasons[s.Name] = s.Reason
	}
	if reasons["firefox"] != SkipIntelOnly || reasons["postgresql@17"] != SkipUnavailable || reasons["font-fira-code"] != SkipDisabled || len(reasons) != 3 {
		t.Errorf("skipped = %v", reasons)
	}
	if strings.Join(p.Other, "|") != "mas Things 3|vscode ms-python.python" {
		t.Errorf("other = %v", p.Other)
	}
	// The Brewfile to run drops what is skipped and keeps the rest.
	for _, gone := range []string{"firefox", "postgresql@17", "font-fira-code"} {
		if strings.Contains(p.InstallBrewfile, gone) {
			t.Errorf("%s is still in the Brewfile to run", gone)
		}
	}
	if !strings.Contains(p.InstallBrewfile, "terraform") || !strings.Contains(p.InstallBrewfile, "Things 3") {
		t.Errorf("Brewfile to run = %q", p.InstallBrewfile)
	}
	if err := CheckBrewfile(p.InstallBrewfile); err != nil {
		t.Errorf("the Brewfile to run isn't safe: %v", err)
	}
}

func TestPlanArmOnlyOnIntel(t *testing.T) {
	b := sample()
	env := baseEnv()
	env.Arch = "x86_64"
	env.Avail = map[string]Avail{"cask:firefox": {NeedsArch: "arm64"}, "cask:font-fira-code": {NeedsArch: "x86_64"}}
	p := NewPlan(&b, env)
	var got []string
	for _, s := range p.Skipped {
		got = append(got, s.Name+":"+s.Reason)
	}
	if !slices.Contains(got, "firefox:"+SkipArmOnly) || len(got) != 1 {
		t.Errorf("skipped = %v", got)
	}
	if !p.DifferentCPU {
		t.Error("the CPU differs from the bundle's and the plan doesn't say so")
	}
	if NewPlan(&b, baseEnv()).DifferentCPU {
		t.Error("same CPU reported as different")
	}
}

func TestPlanTaps(t *testing.T) {
	b := sample()
	// Terraform comes from a tap that the Brewfile lists, and a second one only its name implies.
	b.Brewfile += "brew \"other/stuff/tool\"\n"
	p := NewPlan(&b, baseEnv())
	if strings.Join(p.TapsToAdd, ",") != "hashicorp/tap,other/stuff" {
		t.Errorf("taps to add = %v", p.TapsToAdd)
	}
	if len(p.TapsPresent) != 0 {
		t.Errorf("taps present = %v", p.TapsPresent)
	}
	env := baseEnv()
	env.Tapped["hashicorp/tap"] = true
	if p := NewPlan(&b, env); slices.Contains(p.TapsToAdd, "hashicorp/tap") || strings.Join(p.TapsPresent, ",") != "hashicorp/tap" {
		t.Errorf("a tap that is here was added again: %v present %v", p.TapsToAdd, p.TapsPresent)
	}
}

func TestPlanIgnoresRetiredTaps(t *testing.T) {
	b := Bundle{Manifest: NewManifest("1", "arm64", false), Brewfile: "tap \"homebrew/core\"\ntap \"Homebrew/Bundle\"\ntap \"homebrew/cask-fonts\"\ntap \"acme/tools\"\nbrew \"wget\"\n"}
	p := NewPlan(&b, Env{Arch: "arm64", Installed: map[string]bool{}, Tapped: map[string]bool{}})
	if strings.Join(p.TapsToAdd, ",") != "acme/tools" || len(p.TapsPresent) != 0 {
		t.Errorf("taps = %v %v", p.TapsToAdd, p.TapsPresent)
	}
	if strings.Contains(strings.ToLower(p.InstallBrewfile), "homebrew/") || !strings.Contains(p.InstallBrewfile, "acme/tools") || !strings.Contains(p.InstallBrewfile, "wget") {
		t.Errorf("Brewfile to run = %q", p.InstallBrewfile)
	}
}

func TestPlanImpliedTap(t *testing.T) {
	b := Bundle{Manifest: NewManifest("1", "arm64", false), Brewfile: "brew \"acme/tools/widget\"\n"}
	p := NewPlan(&b, baseEnv())
	if strings.Join(p.TapsToAdd, ",") != "acme/tools" || names(p.Install) != "acme/tools/widget" {
		t.Errorf("plan = %+v", p)
	}
}

func TestPlanPinsAndServices(t *testing.T) {
	b := sample()
	b.Data.Pins = []PinRef{{Name: "wget"}, {Name: "postgresql@17"}, {Name: "gone"}}
	b.Data.Services = []string{"postgresql@17", "gone"}
	p := NewPlan(&b, baseEnv())
	if len(p.Pins) != 2 || len(p.Services) != 1 || p.Services[0] != "postgresql@17" {
		t.Errorf("pins = %v services = %v", p.Pins, p.Services)
	}
	// A package that is skipped can't be pinned or started.
	env := baseEnv()
	env.Avail["formula:postgresql@17"] = Avail{Missing: true}
	p = NewPlan(&b, env)
	if len(p.Pins) != 1 || len(p.Services) != 0 {
		t.Errorf("pins = %v services = %v", p.Pins, p.Services)
	}
}

func TestPlanWithoutData(t *testing.T) {
	b := sample()
	b.Manifest.HasData = false
	b.Data = Data{}
	p := NewPlan(&b, baseEnv())
	if p.HasData || len(p.Pins) != 0 || p.Merge.Favorites != 0 {
		t.Errorf("plan = %+v", p)
	}
}

func TestMergeCountsAndApply(t *testing.T) {
	future := time.Now().Add(72 * time.Hour).Format(time.RFC3339)
	past := time.Now().Add(-time.Hour).Format(time.RFC3339)
	d := Data{
		Favorites: []string{"formula:wget", "cask:firefox"},
		Tags:      map[string][]string{"formula:wget": {"cli", "net"}, "cask:firefox": {"web"}},
		Notes:     map[string]string{"formula:wget": "theirs", "cask:firefox": "new note", "formula:jq": "jq note"},
		Held:      map[string]string{"cask:firefox": future, "formula:jq": past, "formula:wget": future},
		Settings:  Settings{CoolOffDays: 7, DiscoverOff: true},
	}.normal()
	mine := store.UserData{
		Favorites: map[string]bool{"formula:wget": true},
		Tags:      map[string][]string{"formula:wget": {"cli", "mine"}},
		Notes:     map[string]string{"formula:wget": "mine", "formula:jq": ""},
		Snoozed:   map[string]string{"formula:wget": future},
		Settings:  store.Settings{CoolOffDays: 3, CaskAppDir: "/keep", AssistantOn: true},
	}
	env := baseEnv()
	env.Mine = mine
	m := planMerge(d, env)
	if m.Favorites != 1 || m.Tags != 2 || m.Notes != 2 || m.NotesKept != 1 || m.Held != 1 {
		t.Errorf("merge = %+v", m)
	}
	if strings.Join(m.Settings, ",") != SettingCoolOff+","+SettingDiscover {
		t.Errorf("settings = %v", m.Settings)
	}

	Apply(d, &mine)
	if !mine.Favorites["cask:firefox"] || !mine.Favorites["formula:wget"] {
		t.Errorf("favorites = %v", mine.Favorites)
	}
	if strings.Join(mine.Tags["formula:wget"], ",") != "cli,mine,net" || strings.Join(mine.Tags["cask:firefox"], ",") != "web" {
		t.Errorf("tags = %v", mine.Tags)
	}
	if mine.Notes["formula:wget"] != "mine" || mine.Notes["cask:firefox"] != "new note" || mine.Notes["formula:jq"] != "jq note" {
		t.Errorf("notes = %v", mine.Notes)
	}
	if mine.Snoozed["cask:firefox"] != future || mine.Snoozed["formula:jq"] != "" {
		t.Errorf("held = %v", mine.Snoozed)
	}
	if mine.Settings.CoolOffDays != 7 || !mine.Settings.DiscoverOff {
		t.Errorf("settings = %+v", mine.Settings)
	}
	if mine.Settings.CaskAppDir != "/keep" || !mine.Settings.AssistantOn {
		t.Errorf("machine settings changed: %+v", mine.Settings)
	}
	// A second merge changes nothing.
	again := planMerge(d, Env{Mine: mine})
	if again.Favorites != 0 || again.Tags != 0 || again.Notes != 0 || again.Held != 0 || len(again.Settings) != 0 {
		t.Errorf("second merge = %+v", again)
	}
}

func TestSummarizeHasNoNotes(t *testing.T) {
	b := sample()
	s := Summarize(&b)
	if len(s.Formulae) != 3 || len(s.Casks) != 2 || len(s.Taps) != 2 || len(s.Other) != 2 || s.Notes != 1 || s.Tagged != 1 || s.Pins != 1 || s.Services != 1 || s.Held != 1 || s.Favorites != 1 {
		t.Errorf("summary = %+v", s)
	}
}
