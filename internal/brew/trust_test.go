package brew

import (
	"context"
	"slices"
	"strings"
	"testing"
)

// From `brew trust --json=v1` on Homebrew 7.0.21, plus a command and a tap
// trusted by its web address.
const trustJSONOut = `{
  "taps": ["hashicorp/tap", "costerwi/calculix", "github.com/someone/homebrew-odd"],
  "formulae": ["hashicorp/tap/terraform", "costerwi/calculix/calculix-ccx"],
  "casks": ["zz-forktest/verify/mead-control"],
  "commands": ["acme/tools/hello"]
}`

func TestParseTrust(t *testing.T) {
	got, err := ParseTrust(trustJSONOut)
	if err != nil {
		t.Fatal(err)
	}
	if !got.Supported {
		t.Error("a Homebrew that lists trust is supported")
	}
	var names []string
	for _, e := range got.Entries {
		names = append(names, string(e.Kind)+":"+e.Name)
	}
	want := []string{
		"tap:costerwi/calculix", "tap:github.com/someone/homebrew-odd", "tap:hashicorp/tap",
		"formula:costerwi/calculix/calculix-ccx", "formula:hashicorp/tap/terraform",
		"cask:zz-forktest/verify/mead-control", "command:acme/tools/hello",
	}
	if !slices.Equal(names, want) {
		t.Errorf("entries = %v, want %v", names, want)
	}
	byName := map[string]TrustEntry{}
	for _, e := range got.Entries {
		byName[e.Name] = e
	}
	if e := byName["hashicorp/tap/terraform"]; e.Tap != "hashicorp/tap" || e.Item != "terraform" || e.ByRemote {
		t.Errorf("formula entry = %+v", e)
	}
	if e := byName["hashicorp/tap"]; e.Tap != "hashicorp/tap" || e.Item != "" || e.ByRemote {
		t.Errorf("tap entry = %+v", e)
	}
	if e := byName["github.com/someone/homebrew-odd"]; !e.ByRemote {
		t.Errorf("a tap named by its web address should say so: %+v", e)
	}
}

func TestParseTrustOlderOutput(t *testing.T) {
	// A Homebrew before commands could be trusted has no commands key.
	got, err := ParseTrust(`{"taps": [], "formulae": ["a/b/c"], "casks": []}`)
	if err != nil || len(got.Entries) != 1 || got.Entries[0].Kind != TrustFormula {
		t.Errorf("ParseTrust = %+v, %v", got, err)
	}
	empty, err := ParseTrust(`{"taps":[],"formulae":[],"casks":[],"commands":[]}`)
	if err != nil || empty.Entries == nil || len(empty.Entries) != 0 {
		t.Errorf("an empty list must be [] and not null: %+v, %v", empty, err)
	}
	if _, err := ParseTrust("nope"); err == nil {
		t.Error("want an error for bad output")
	}
}

func TestTrustArgs(t *testing.T) {
	tests := []struct {
		trust bool
		kind  TrustKind
		name  string
		want  string
		err   string
	}{
		{true, TrustTap, "hashicorp/tap", "trust --tap hashicorp/tap", ""},
		{false, TrustTap, "hashicorp/tap", "untrust --tap hashicorp/tap", ""},
		{true, TrustFormula, "hashicorp/tap/terraform", "trust --formula hashicorp/tap/terraform", ""},
		{false, TrustCask, "a/b/c", "untrust --cask a/b/c", ""},
		{true, TrustCommand, "a/b/hello", "trust --command a/b/hello", ""},
		{true, TrustFormula, "terraform", "", "with the tap"},
		{true, TrustFormula, "a/terraform", "", "with the tap"},
		{true, TrustTap, "hashicorp", "", "user/repo"},
		{true, TrustFormula, "--tap", "", "invalid package name"},
		{true, TrustFormula, "a/b/c d", "", "invalid package name"},
		{true, TrustFormula, "a/../c", "", "invalid package name"},
		{false, TrustTap, "https://github.com/foo/bar", "untrust --tap https://github.com/foo/bar", ""},
		{false, TrustTap, "git@github.com:foo/bar.git", "untrust --tap git@github.com:foo/bar.git", ""},
		{false, TrustTap, "ssh://git@host/foo/bar", "untrust --tap ssh://git@host/foo/bar", ""},
		{false, TrustTap, "git://host/foo/bar.git", "untrust --tap git://host/foo/bar.git", ""},
		{true, TrustTap, "https://host/foo/bar;rm -rf", "", "invalid tap address"},
		{true, TrustTap, "https://host/$(id)", "", "invalid tap address"},
		{true, TrustTap, "https://host/a b", "", "invalid tap address"},
		{true, TrustTap, "https://host/a\nb", "", "invalid tap address"},
		{true, TrustTap, "ftp://host/foo", "", "invalid tap address"},
		{true, TrustTap, "file:///etc/passwd", "", "invalid tap address"},
		{true, TrustTap, "https://host/../x", "", "invalid tap address"},
		{true, TrustTap, "https://", "", "invalid tap address"},
		{true, "everything", "a/b", "", "don't know"},
		{true, "", "a/b", "", "don't know"},
	}
	for _, tc := range tests {
		got, err := TrustArgs(tc.trust, tc.kind, tc.name)
		if tc.err != "" {
			if err == nil || !strings.Contains(err.Error(), tc.err) {
				t.Errorf("TrustArgs(%v, %q, %q) error = %v, want %q", tc.trust, tc.kind, tc.name, err, tc.err)
			}
			continue
		}
		if err != nil || strings.Join(got, " ") != tc.want {
			t.Errorf("TrustArgs(%v, %q, %q) = %v, %v; want %q", tc.trust, tc.kind, tc.name, got, err, tc.want)
		}
	}
}

func TestLoadTrustRunsTheJSONListing(t *testing.T) {
	fakeBrewScript(t, `[ "$*" = "trust --json=v1" ] || { echo "wrong args: $*" >&2; exit 1; }
echo '{"taps":["a/b"],"formulae":["a/b/c"],"casks":[],"commands":[]}'
`)
	got, err := LoadTrust(context.Background())
	if err != nil || !got.Supported || len(got.Entries) != 2 {
		t.Errorf("LoadTrust = %+v, %v", got, err)
	}
}

func TestLoadTrustOnAHomebrewWithoutIt(t *testing.T) {
	fakeBrewScript(t, "echo 'Error: Unknown command: brew trust' >&2; exit 1\n")
	got, err := LoadTrust(context.Background())
	if err != nil || got.Supported || got.Entries == nil || len(got.Entries) != 0 {
		t.Errorf("LoadTrust = %+v, %v; want unsupported and no error", got, err)
	}
}

func TestLoadTrustReportsOtherErrors(t *testing.T) {
	fakeBrewScript(t, "echo 'Error: trust.json is insecure' >&2; exit 1\n")
	if _, err := LoadTrust(context.Background()); err == nil || !strings.Contains(err.Error(), "insecure") {
		t.Errorf("err = %v, want brew's message", err)
	}
}

func TestTrustEntryMarksWebAddressesAsRemote(t *testing.T) {
	for _, name := range []string{"https://github.com/foo/bar", "git@github.com:foo/bar.git", "ssh://git@host/foo/bar"} {
		if e := trustEntry(TrustTap, name); !e.ByRemote {
			t.Errorf("%q should be ByRemote", name)
		}
	}
	if trustEntry(TrustTap, "foo/bar").ByRemote {
		t.Error("user/repo is not by remote")
	}
}

func TestTrustArgsForARemoteEntryFromTheListing(t *testing.T) {
	list, err := ParseTrust(`{"taps":["https://github.com/foo/bar"],"formulae":[],"casks":[],"commands":[]}`)
	if err != nil || len(list.Entries) != 1 || !list.Entries[0].ByRemote {
		t.Fatalf("%+v %v", list, err)
	}
	args, err := TrustArgs(false, list.Entries[0].Kind, list.Entries[0].Name)
	if err != nil || strings.Join(args, " ") != "untrust --tap https://github.com/foo/bar" {
		t.Errorf("got %v, %v", args, err)
	}
}
