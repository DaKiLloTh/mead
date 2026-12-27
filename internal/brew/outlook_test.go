package brew

import (
	"context"
	"slices"
	"strings"
	"testing"

	"mead/internal/platform"
)

func mac(arch string, major int) platform.Mac {
	return platform.Mac{Arch: arch, Major: major}
}

func names(l []OutlookPackage) []string {
	out := []string{}
	for _, p := range l {
		out = append(out, p.Name)
	}
	return out
}

func TestBottleTag(t *testing.T) {
	for _, tc := range []struct {
		m    platform.Mac
		want string
	}{
		{mac("arm64", 26), "arm64_tahoe"},
		{mac("arm64", 14), "arm64_sonoma"},
		{mac("x86_64", 14), "sonoma"},
		{mac("x86_64", 13), "ventura"},
		{mac("arm64", 27), "arm64_golden_gate"},
		{mac("arm64", 99), ""},
		{mac("arm64", 0), ""},
	} {
		if got := BottleTag(tc.m); got != tc.want {
			t.Errorf("BottleTag(%+v) = %q, want %q", tc.m, got, tc.want)
		}
	}
}

func TestOutlookFor(t *testing.T) {
	intel := []OutlookEvent{{"intelStops", "2027-09-01"}}
	shift := []OutlookEvent{{"tierShift", "2027-09"}}
	none := []OutlookEvent{}
	for _, tc := range []struct {
		name     string
		m        platform.Mac
		status   string
		relevant bool
		events   []OutlookEvent
	}{
		{"Intel Ventura", mac("x86_64", 13), OutlookIntel, true, intel},
		{"Intel Sonoma", mac("x86_64", 14), OutlookIntel, true, intel},
		{"Intel Tahoe", mac("x86_64", 26), OutlookIntel, true, intel},
		{"Apple Silicon Big Sur", mac("arm64", 11), OutlookUnsupported, true, shift},
		{"Apple Silicon Ventura", mac("arm64", 13), OutlookTier3, true, shift},
		{"Apple Silicon Sonoma", mac("arm64", 14), OutlookTier3, true, shift},
		{"Apple Silicon Sequoia", mac("arm64", 15), OutlookApproaching, true, shift},
		{"Apple Silicon Tahoe", mac("arm64", 26), OutlookOK, false, none},
		{"Apple Silicon Golden Gate", mac("arm64", 27), OutlookOK, false, none},
		{"unknown version", mac("arm64", 0), OutlookOK, false, none},
	} {
		t.Run(tc.name, func(t *testing.T) {
			o := OutlookFor(tc.m)
			if o.Status != tc.status || o.Relevant != tc.relevant || !slices.Equal(o.Events, tc.events) {
				t.Errorf("got %s relevant=%v %v, want %s relevant=%v %v", o.Status, o.Relevant, o.Events, tc.status, tc.relevant, tc.events)
			}
		})
	}
}

func TestUsable(t *testing.T) {
	reloc := ":any_skip_relocation"
	for _, tc := range []struct {
		name    string
		m       platform.Mac
		bottles []Bottle
		want    bool
	}{
		{"exact tag", mac("arm64", 14), []Bottle{{"arm64_sonoma", ":any"}}, true},
		{"none at all", mac("arm64", 14), nil, false},
		{"all", mac("x86_64", 14), []Bottle{{"all", reloc}}, true},
		{"only the newer macOS", mac("arm64", 14), []Bottle{{"arm64_tahoe", reloc}}, false},
		{"older relocatable bottle", mac("arm64", 15), []Bottle{{"arm64_sonoma", reloc}}, true},
		{"older bottle tied to its prefix", mac("arm64", 15), []Bottle{{"arm64_sonoma", "/opt/homebrew/Cellar"}}, false},
		{"Apple Silicon bottle on Intel", mac("x86_64", 14), []Bottle{{"arm64_sonoma", reloc}}, false},
		{"Intel bottle on Apple Silicon", mac("arm64", 14), []Bottle{{"sonoma", reloc}}, false},
		{"Linux only", mac("x86_64", 14), []Bottle{{"x86_64_linux", reloc}}, false},
		{"Intel exact", mac("x86_64", 14), []Bottle{{"sonoma", ":any"}, {"arm64_sequoia", reloc}}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := usable(tc.m, tc.bottles); got != tc.want {
				t.Errorf("usable = %v, want %v", got, tc.want)
			}
		})
	}
}

func formulae() []FormulaBottles {
	return []FormulaBottles{
		{Name: "wget", Version: "1.25", PouredFromBottle: true, Bottles: []Bottle{{"arm64_sonoma", ":any"}, {"sonoma", ":any"}, {"arm64_tahoe", ":any"}, {"tahoe", ":any"}}},
		{Name: "jq", Version: "1.8", PouredFromBottle: true, Bottles: []Bottle{{"all", ":any_skip_relocation"}}},
		{Name: "newtool", Version: "2.0", PouredFromBottle: true, Bottles: []Bottle{{"arm64_tahoe", "/opt/homebrew/Cellar"}, {"tahoe", "/usr/local/Cellar"}}},
		{Name: "terraform", Version: "1.5", PouredFromBottle: false},
		{Name: "handbuilt", Version: "0.1", PouredFromBottle: false, Bottles: []Bottle{{"arm64_sonoma", ":any"}, {"sonoma", ":any"}}},
	}
}

func TestComputeOutlook(t *testing.T) {
	source := []string{"handbuilt", "terraform"}
	noBottle := []string{"newtool", "terraform"}
	risk := []string{"jq", "wget"}
	for _, tc := range []struct {
		name   string
		m      platform.Mac
		atRisk []string
	}{
		{"Apple Silicon Sonoma", mac("arm64", 14), risk},
		{"Intel Sonoma", mac("x86_64", 14), risk},
		// Sequoia is Tier 1 for now, so nothing is at risk yet.
		{"Apple Silicon Sequoia", mac("arm64", 15), []string{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			o := ComputeOutlook(tc.m, formulae())
			if !o.Relevant || o.Checked != 5 {
				t.Fatalf("relevant=%v checked=%d", o.Relevant, o.Checked)
			}
			if got := names(o.BuiltFromSource); !slices.Equal(got, source) {
				t.Errorf("source = %v, want %v", got, source)
			}
			if got := names(o.NoBottle); !slices.Equal(got, noBottle) {
				t.Errorf("noBottle = %v, want %v", got, noBottle)
			}
			if got := names(o.AtRisk); !slices.Equal(got, tc.atRisk) {
				t.Errorf("atRisk = %v, want %v", got, tc.atRisk)
			}
		})
	}
}

// Ventura has no Sonoma or Tahoe bottle that works there, so wget and
// handbuilt (only Sonoma bottles) have none for it. Only jq (all) is usable.
func TestComputeOutlookVentura(t *testing.T) {
	for _, arch := range []string{"arm64", "x86_64"} {
		o := ComputeOutlook(mac(arch, 13), formulae())
		if got := names(o.NoBottle); !slices.Equal(got, []string{"handbuilt", "newtool", "terraform", "wget"}) {
			t.Errorf("%s noBottle = %v", arch, got)
		}
		if got := names(o.AtRisk); !slices.Equal(got, []string{"jq"}) {
			t.Errorf("%s atRisk = %v", arch, got)
		}
	}
}

// Intel Tahoe has every bottle these formulae offer, so only terraform lacks one.
func TestComputeOutlookIntelTahoe(t *testing.T) {
	o := ComputeOutlook(mac("x86_64", 26), formulae())
	if got := names(o.NoBottle); !slices.Equal(got, []string{"terraform"}) {
		t.Errorf("noBottle = %v", got)
	}
	if got := names(o.AtRisk); !slices.Equal(got, []string{"jq", "newtool", "wget"}) {
		t.Errorf("atRisk = %v", got)
	}
}

func TestComputeOutlookSkipsMacsThatNeedNoWarning(t *testing.T) {
	o := ComputeOutlook(mac("arm64", 26), formulae())
	if o.Relevant || o.Checked != 0 || len(o.NoBottle) != 0 {
		t.Errorf("Tahoe on Apple Silicon: %+v", o)
	}
}

func TestComputeOutlookCutsLongLists(t *testing.T) {
	var many []FormulaBottles
	for i := range maxOutlookListing + 5 {
		many = append(many, FormulaBottles{Name: strings.Repeat("a", 1+i) + "x", PouredFromBottle: true})
	}
	o := ComputeOutlook(mac("x86_64", 14), many)
	if len(o.NoBottle) != maxOutlookListing || !o.Truncated {
		t.Errorf("len=%d truncated=%v", len(o.NoBottle), o.Truncated)
	}
}

const outlookJSON = `{"formulae":[
 {"name":"wget","bottle":{"stable":{"files":{"sonoma":{"cellar":":any"},"arm64_sonoma":{"cellar":":any"}}}},
  "installed":[{"version":"1.24","poured_from_bottle":true},{"version":"1.25","poured_from_bottle":true}]},
 {"name":"terraform","bottle":{},"installed":[{"version":"1.5.7","poured_from_bottle":false}]},
 {"name":"old","bottle":{"stable":{"files":{"all":{"cellar":":any_skip_relocation"}}}},"installed":[{"version":"1"}]},
 {"name":"notinstalled","installed":[]}
]}`

func TestDecodeOutlookFormulae(t *testing.T) {
	got, err := decodeOutlookFormulae([]byte(outlookJSON))
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 3 {
		t.Fatalf("got %d formulae", len(got))
	}
	byName := map[string]FormulaBottles{}
	for _, f := range got {
		byName[f.Name] = f
	}
	if w := byName["wget"]; w.Version != "1.25" || !w.PouredFromBottle || len(w.Bottles) != 2 {
		t.Errorf("wget = %+v", w)
	}
	if tf := byName["terraform"]; tf.PouredFromBottle || len(tf.Bottles) != 0 {
		t.Errorf("terraform = %+v", tf)
	}
	if !byName["old"].PouredFromBottle {
		t.Error("a keg that doesn't say how it was installed should count as a bottle")
	}
	if _, err := decodeOutlookFormulae([]byte("nope")); err == nil {
		t.Error("bad JSON accepted")
	}
}

func TestLoadOutlook(t *testing.T) {
	ctx := context.Background()
	fakeBrewScript(t, "cat <<'EOF'\n"+outlookJSON+"\nEOF\n")
	o, err := LoadOutlook(ctx, mac("x86_64", 14))
	if err != nil {
		t.Fatal(err)
	}
	if got := names(o.NoBottle); !slices.Equal(got, []string{"terraform"}) {
		t.Errorf("noBottle = %v", got)
	}
	if got := names(o.AtRisk); !slices.Equal(got, []string{"old", "wget"}) {
		t.Errorf("atRisk = %v", got)
	}
	fakeBrewScript(t, "echo should not run >&2; exit 1")
	if o, err := LoadOutlook(ctx, mac("arm64", 26)); err != nil || o.Relevant {
		t.Errorf("Tahoe: %+v, %v", o, err)
	}
	if _, err := LoadOutlook(ctx, mac("x86_64", 14)); err == nil {
		t.Error("brew failure not reported")
	}
	fakeBrewScript(t, "echo not json")
	if _, err := LoadOutlook(ctx, mac("x86_64", 14)); err == nil {
		t.Error("bad output not reported")
	}
}
