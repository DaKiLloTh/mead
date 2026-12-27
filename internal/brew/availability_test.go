package brew

import "testing"

func TestDecodeAvailability(t *testing.T) {
	got := decodeAvailability([]byte(`{
	  "formulae": [{"name": "wget", "disabled": false}, {"name": "old", "disabled": true}],
	  "casks": [
	    {"token": "intel-app", "depends_on": {"arch": [{"type": "x86_64", "bits": 64}]}},
	    {"token": "arm-app", "depends_on": {"arch": ["arm64"], "macos": {">=": ["14"]}}},
	    {"token": "both", "depends_on": {"arch": ["arm64", "intel"]}},
	    {"token": "plain", "depends_on": {"macos": {">=": ["14"]}}},
	    {"token": "gone", "disabled": true}
	  ]}`))
	want := map[string]PackageAvailability{
		"formula:wget": {}, "formula:old": {Disabled: true},
		"cask:intel-app": {NeedsArch: "x86_64"}, "cask:arm-app": {NeedsArch: "arm64"},
		"cask:both": {}, "cask:plain": {}, "cask:gone": {Disabled: true},
	}
	if len(got) != len(want) {
		t.Fatalf("got %v", got)
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("%s = %+v, want %+v", k, got[k], v)
		}
	}
	if len(decodeAvailability([]byte("nope"))) != 0 {
		t.Error("garbage gave an answer")
	}
}

func TestCaskArchNames(t *testing.T) {
	for in, want := range map[string]string{"arm64": "arm64", "AARCH64": "arm64", "intel": "x86_64", "x86_64": "x86_64", "amd64": "x86_64", "ppc": ""} {
		if got := caskArch([]any{in}); got != want {
			t.Errorf("%s = %q, want %q", in, got, want)
		}
	}
	if caskArch(nil) != "" || caskArch([]any{42}) != "" {
		t.Error("nothing to read should give no arch")
	}
}

func TestAvailKey(t *testing.T) {
	if availKey("Wget", false) != "formula:wget" || availKey("Firefox", true) != "cask:firefox" {
		t.Error("keys")
	}
}
