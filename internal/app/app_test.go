package app

import (
	"bytes"
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"mead/internal/brew"
	"mead/internal/platform"
	"mead/internal/store"
)

// TestGistURLRegexExcludesTrailingPunctuation guards against gistURLRe's
// old greedy \S+ path segment, which would sweep up trailing punctuation
// from surrounding prose (e.g. a sentence-ending period) into the captured
// URL, producing a broken link when the frontend renders it as an <a href>.
func TestGistURLRegexExcludesTrailingPunctuation(t *testing.T) {
	const url = "https://gist.github.com/some-user/abc123def456"

	cases := []struct {
		name  string
		input string
		want  string
	}{
		{
			name:  "url alone",
			input: url,
			want:  url,
		},
		{
			name:  "url followed by period",
			input: url + ".",
			want:  url,
		},
		{
			name:  "url followed by other punctuation",
			input: "See the gist: " + url + "!",
			want:  url,
		},
		{
			name:  "url mid-sentence with trailing comma",
			input: "uploaded to " + url + ", check it out",
			want:  url,
		},
		{
			name:  "url wrapped in quotes",
			input: `"` + url + `"`,
			want:  url,
		},
		{
			name:  "url followed by closing paren",
			input: "(" + url + ")",
			want:  url,
		},
		{
			name:  "url with no surrounding punctuation context",
			input: "Log uploaded successfully\n" + url + "\nDone.",
			want:  url,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := gistURLRe.FindString(tc.input)
			if got != tc.want {
				t.Errorf("gistURLRe.FindString(%q) = %q, want %q", tc.input, got, tc.want)
			}
		})
	}
}

// TestDecodeDataURLPNG covers decodeDataURLPNG, used by
// ExportDependencyGraphPNG to turn what the frontend graph library's
// cy.png()/canvas.toDataURL() produces into raw bytes before writing them
// to the path the user chose in the native save dialog.
func TestDecodeDataURLPNG(t *testing.T) {
	raw := []byte("not really a png, just some bytes\x00\x01\x02")
	b64 := base64.StdEncoding.EncodeToString(raw)

	cases := []struct {
		name    string
		input   string
		want    []byte
		wantErr bool
	}{
		{
			name:  "real data URL prefix is stripped",
			input: "data:image/png;base64," + b64,
			want:  raw,
		},
		{
			name:  "bare base64 with no data URL prefix",
			input: b64,
			want:  raw,
		},
		{
			name:    "malformed base64 is rejected",
			input:   "data:image/png;base64,not-valid-base64!!!",
			wantErr: true,
		},
		{
			name:    "empty string is rejected",
			input:   "",
			want:    []byte{},
			wantErr: false,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := decodeDataURLPNG(tc.input)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("decodeDataURLPNG(%q): expected an error, got none", tc.input)
				}
				return
			}
			if err != nil {
				t.Fatalf("decodeDataURLPNG(%q): unexpected error: %v", tc.input, err)
			}
			if !bytes.Equal(got, tc.want) {
				t.Errorf("decodeDataURLPNG(%q) = %v, want %v", tc.input, got, tc.want)
			}
		})
	}
}

func TestBuildUpgradeFormulaeArgs(t *testing.T) {
	got, err := buildUpgradeFormulaeArgs([]string{"curl", "hashicorp/tap/terraform"})
	want := []string{"upgrade", "--formula", "curl", "hashicorp/tap/terraform"}
	if err != nil || !slices.Equal(got, want) {
		t.Errorf("got %v, %v; want %v", got, err, want)
	}
	// With no names brew would upgrade everything.
	for _, names := range [][]string{nil, {}, {"curl", "--greedy"}, {""}} {
		if got, err := buildUpgradeFormulaeArgs(names); err == nil {
			t.Errorf("%q: got %v, want an error", names, got)
		}
	}
}

func TestBuildLinkArgs(t *testing.T) {
	for _, tc := range []struct {
		overwrite, force bool
		want             []string
	}{
		{false, false, []string{"link", "--formula", "node"}},
		{true, false, []string{"link", "--formula", "--overwrite", "node"}},
		{false, true, []string{"link", "--formula", "--force", "node"}},
		{true, true, []string{"link", "--formula", "--overwrite", "--force", "node"}},
	} {
		if got := buildLinkArgs("node", tc.overwrite, tc.force); !slices.Equal(got, tc.want) {
			t.Errorf("overwrite %v, force %v: got %v, want %v", tc.overwrite, tc.force, got, tc.want)
		}
	}
}

func TestLinkPreviewRefusesInvalidNames(t *testing.T) {
	if _, err := (&App{}).LinkPreview("--force"); err == nil {
		t.Error("want an error")
	}
}

func TestExistingOrFolder(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "store.json")
	if got := existingOrFolder(file); got != dir {
		t.Errorf("before anything is saved: got %q, want the folder %q", got, dir)
	}
	if err := os.WriteFile(file, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := existingOrFolder(file); got != file {
		t.Errorf("once the file exists: got %q, want %q", got, file)
	}
	if got := existingOrFolder(""); got != "" {
		t.Errorf("no file: got %q, want empty", got)
	}
}

func TestKeepArgs(t *testing.T) {
	if got, want := keepArgs("jq", true), []string{"tab", "--formula", "--installed-on-request", "jq"}; !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
	if got, want := keepArgs("jq", false), []string{"tab", "--formula", "--no-installed-on-request", "jq"}; !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestPinArgs(t *testing.T) {
	tests := []struct {
		verb, name string
		isCask     bool
		want       []string
	}{
		{"pin", "wget", false, []string{"pin", "wget"}},
		{"unpin", "wget", false, []string{"unpin", "wget"}},
		{"pin", "firefox", true, []string{"pin", "--cask", "firefox"}},
		{"unpin", "firefox", true, []string{"unpin", "--cask", "firefox"}},
	}
	for _, tc := range tests {
		got := pinArgs(tc.verb, tc.name, tc.isCask)
		if !slices.Equal(got, tc.want) {
			t.Errorf("pinArgs(%q, %q, %v) = %v, want %v", tc.verb, tc.name, tc.isCask, got, tc.want)
		}
	}
}

func TestUpgradeAllTitle(t *testing.T) {
	for want, g := range map[string]brew.Greedy{
		"Upgrade all packages":                                            {},
		"Upgrade all packages (including auto-updating casks)":            {AutoUpdates: true},
		"Upgrade all packages (including casks marked latest)":            {Latest: true},
		"Upgrade all packages (including auto-updating and latest casks)": {AutoUpdates: true, Latest: true},
	} {
		if got := upgradeAllTitle(g); got != want {
			t.Errorf("upgradeAllTitle(%+v) = %q, want %q", g, got, want)
		}
	}
}

// The two Updates switches are saved and read back through the App.
func TestIncludeCasksRoundTrip(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	if got := a.IncludeCasks(); got != (brew.Greedy{}) {
		t.Fatalf("default = %+v, want both off", got)
	}
	if err := a.SetIncludeCasks(brew.Greedy{Latest: true}); err != nil {
		t.Fatal(err)
	}
	if got := a.IncludeCasks(); got != (brew.Greedy{Latest: true}) {
		t.Errorf("after save = %+v", got)
	}
}

func TestRevealServiceFileRefusesBadNames(t *testing.T) {
	a := &App{ctx: context.Background()}
	if err := a.RevealServiceFile("--all"); err == nil {
		t.Error("want an error for a name that isn't a service")
	}
}

// The Intel Mac notice shows on Intel only, until it is dismissed, and stays
// dismissed.
func TestIntelNotice(t *testing.T) {
	for _, tc := range []struct {
		name  string
		intel bool
		want  bool
	}{
		{"Intel Mac", true, true},
		{"Apple Silicon or Rosetta", false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := &App{store: store.NewInMemory(), intelMac: func() bool { return tc.intel }}
			if got := a.IntelNotice(); got != tc.want {
				t.Errorf("IntelNotice() = %v, want %v", got, tc.want)
			}
			if err := a.DismissIntelNotice(); err != nil {
				t.Fatal(err)
			}
			if a.IntelNotice() {
				t.Error("still shown after dismissing")
			}
		})
	}
}

func TestIntelNoticeDefaultsToThePlatform(t *testing.T) {
	a := &App{store: store.NewInMemory()}
	if got, want := a.IntelNotice(), platform.RunningOnIntelMac(); got != want {
		t.Errorf("IntelNotice() = %v, want %v", got, want)
	}
}

func TestDoctorFixArgs(t *testing.T) {
	title, args, err := doctorFixArgs("link", []string{"jq", "wget"})
	if err != nil || title != "Link jq, wget" || !slices.Equal(args, []string{"link", "--formula", "jq", "wget"}) {
		t.Errorf("link: %q %q %v", title, args, err)
	}
	if _, args, err := doctorFixArgs("cleanup", nil); err != nil || !slices.Equal(args, []string{"cleanup"}) {
		t.Errorf("cleanup: %q %v", args, err)
	}
	for _, bad := range []struct {
		kind  string
		names []string
	}{{"link", nil}, {"link", []string{"--overwrite"}}, {"link", []string{"a b"}}, {"update-reset", nil}, {"", nil}} {
		if _, _, err := doctorFixArgs(bad.kind, bad.names); err == nil {
			t.Errorf("%v should be refused", bad)
		}
	}
}

func TestDamagedStoreIsReportedOnce(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".config"))
	cfg, err := os.UserConfigDir()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(cfg, "mead"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(cfg, "mead", "store.json"), []byte(`{"history":[{"time":5}]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	a := New(false)
	got := a.DamagedStore()
	if want := filepath.Join(cfg, "mead", "store.json.broken-"); len(got) <= len(want) || got[:len(want)] != want {
		t.Fatalf("DamagedStore() = %q", got)
	}
	if again := a.DamagedStore(); again != "" {
		t.Errorf("second call = %q", again)
	}
}
