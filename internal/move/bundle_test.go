package move

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"mead/internal/store"
)

const goodBrewfile = `tap "hashicorp/tap"
tap "homebrew/bundle"
brew "wget"
brew "hashicorp/tap/terraform", args: ["HEAD"], restart_service: :changed
brew "postgresql@17", link: false
cask "firefox"
cask "font-fira-code", args: { appdir: "/Applications" } # fonts
mas "Things 3", id: 904280696
vscode "ms-python.python"
# a comment

`

func sample() Bundle {
	return Bundle{
		Manifest: NewManifest("3.0.0", "arm64", true),
		Brewfile: goodBrewfile,
		Data: Data{
			Favorites: []string{"formula:wget"},
			Tags:      map[string][]string{"formula:wget": {"cli", "net"}},
			Notes:     map[string]string{"cask:firefox": "work profile"},
			Held:      map[string]string{"cask:firefox": time.Now().Add(48 * time.Hour).Format(time.RFC3339)},
			Pins:      []PinRef{{Name: "postgresql@17"}},
			Services:  []string{"postgresql@17"},
			Settings:  Settings{CoolOffDays: 7, IncludeLatestCasks: true},
		},
	}
}

// makeZip builds a zip with the given files, for the bundles mead didn't write.
func makeZip(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, body := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		_, _ = w.Write([]byte(body))
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func manifestJSON(t *testing.T, m Manifest) string {
	t.Helper()
	raw, err := json.Marshal(m)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestRoundTrip(t *testing.T) {
	file := filepath.Join(t.TempDir(), "mead-move.zip")
	want := sample()
	if err := WriteFile(file, want); err != nil {
		t.Fatal(err)
	}
	st, _ := os.Stat(file)
	if st.Mode().Perm() != 0o600 {
		t.Errorf("mode = %v", st.Mode().Perm())
	}
	got, err := ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if got.Brewfile != want.Brewfile || got.Manifest.Arch != "arm64" || got.Manifest.Format != Format || got.Manifest.App != "mead" {
		t.Errorf("got %+v", got.Manifest)
	}
	if strings.Join(got.Data.Tags["formula:wget"], ",") != "cli,net" || got.Data.Notes["cask:firefox"] != "work profile" ||
		got.Data.Settings.CoolOffDays != 7 || len(got.Data.Pins) != 1 || got.Data.Services[0] != "postgresql@17" || len(got.Data.Held) != 1 {
		t.Errorf("data = %+v", got.Data)
	}
}

func TestRoundTripWithoutData(t *testing.T) {
	b := sample()
	b.Manifest.HasData = false
	raw, err := Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	zr, _ := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	for _, f := range zr.File {
		if f.Name == FileData {
			t.Error("data was written although it wasn't asked for")
		}
	}
	got, err := Read(raw)
	if err != nil || got.Manifest.HasData || len(got.Data.Favorites) != 0 {
		t.Errorf("got %+v, %v", got, err)
	}
}

func TestReadRefusesDamagedBundles(t *testing.T) {
	good := manifestJSON(t, NewManifest("3.0.0", "arm64", true))
	noData := manifestJSON(t, NewManifest("3.0.0", "arm64", false))
	newer := NewManifest("9.0.0", "arm64", false)
	newer.Format = Format + 1
	other := NewManifest("1", "arm64", false)
	other.App = "something else"
	zero := NewManifest("1", "arm64", false)
	zero.Format = 0
	tests := []struct {
		name  string
		raw   []byte
		want  string
		newer bool
	}{
		{"not a zip", []byte("hello"), "isn't a zip", false},
		{"empty", nil, "isn't a zip", false},
		{"truncated zip", makeZip(t, map[string]string{FileManifest: noData, FileBrewfile: goodBrewfile})[:40], "isn't a zip", false},
		{"no manifest", makeZip(t, map[string]string{FileBrewfile: goodBrewfile}), "manifest.json is missing", false},
		{"manifest not json", makeZip(t, map[string]string{FileManifest: "{", FileBrewfile: goodBrewfile}), "manifest.json can't be read", false},
		{"another app", makeZip(t, map[string]string{FileManifest: manifestJSON(t, other), FileBrewfile: ""}), "isn't a mead bundle", false},
		{"format zero", makeZip(t, map[string]string{FileManifest: manifestJSON(t, zero), FileBrewfile: ""}), "isn't a mead bundle", false},
		{"newer format", makeZip(t, map[string]string{FileManifest: manifestJSON(t, newer), FileBrewfile: goodBrewfile}), "newer mead", true},
		{"no Brewfile", makeZip(t, map[string]string{FileManifest: noData}), "Brewfile is missing", false},
		{"data promised but missing", makeZip(t, map[string]string{FileManifest: good, FileBrewfile: goodBrewfile}), "mead-data.json is missing", false},
		{"data not json", makeZip(t, map[string]string{FileManifest: good, FileBrewfile: goodBrewfile, FileData: "[1"}), "mead-data.json can't be read", false},
		{"bad key in data", makeZip(t, map[string]string{FileManifest: good, FileBrewfile: goodBrewfile, FileData: `{"favorites":["../../x"]}`}), "isn't a package", false},
		{"bad pin", makeZip(t, map[string]string{FileManifest: good, FileBrewfile: goodBrewfile, FileData: `{"pins":[{"name":"a b"}]}`}), "isn't a package", false},
		{"bad service", makeZip(t, map[string]string{FileManifest: good, FileBrewfile: goodBrewfile, FileData: `{"services":["a;b"]}`}), "isn't a service", false},
		{"wait out of range", makeZip(t, map[string]string{FileManifest: good, FileBrewfile: goodBrewfile, FileData: `{"settings":{"coolOffDays":4000}}`}), "out of range", false},
		{"unsafe Brewfile", makeZip(t, map[string]string{FileManifest: noData, FileBrewfile: "system \"rm -rf ~\"\n"}), "isn't safe to run", false},
		{"too many files", makeZip(t, map[string]string{"a": "", "b": "", "c": "", "d": "", "e": "", "f": "", "g": "", "h": "", "i": ""}), "too many files", false},
		{"huge file", makeZip(t, map[string]string{FileManifest: noData, FileBrewfile: strings.Repeat("#", maxFileSize+1)}), "too large", false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := Read(tc.raw)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("err = %v, want %q", err, tc.want)
			}
			if tc.newer && !errors.Is(err, ErrNewer) {
				t.Errorf("err = %v, want ErrNewer", err)
			}
		})
	}
}

// Other files in the zip are never read, so a path that climbs out can't matter.
func TestReadIgnoresOtherFiles(t *testing.T) {
	raw := makeZip(t, map[string]string{
		FileManifest: manifestJSON(t, NewManifest("3.0.0", "arm64", false)), FileBrewfile: goodBrewfile,
		"../../evil": "x", "notes.txt": "x",
	})
	if _, err := Read(raw); err != nil {
		t.Fatal(err)
	}
}

func TestReadFileRefusals(t *testing.T) {
	dir := t.TempDir()
	if _, err := ReadFile(filepath.Join(dir, "missing.zip")); err == nil {
		t.Error("a missing file was read")
	}
	if _, err := ReadFile(dir); err == nil || !strings.Contains(err.Error(), "isn't a file") {
		t.Errorf("a folder: %v", err)
	}
	big := filepath.Join(dir, "big.zip")
	f, _ := os.Create(big)
	_ = f.Truncate(MaxBundleSize + 1)
	f.Close()
	if _, err := ReadFile(big); err == nil || !strings.Contains(err.Error(), "isn't a mead bundle") {
		t.Errorf("a huge file: %v", err)
	}
}

func TestMarshalRefusesUnsafeBrewfile(t *testing.T) {
	b := sample()
	b.Brewfile = "brew \"wget\"\nputs `id`\n"
	if _, err := Marshal(b); err == nil {
		t.Error("an unsafe Brewfile was packed")
	}
	if err := WriteFile(filepath.Join(t.TempDir(), "x.zip"), b); err == nil {
		t.Error("an unsafe Brewfile was written")
	}
}

func TestDataFromLeavesMachineSettingsOut(t *testing.T) {
	u := store.UserData{
		Favorites: map[string]bool{"formula:wget": true, "formula:off": false},
		Tags:      map[string][]string{"formula:wget": {"cli"}},
		Notes:     map[string]string{"formula:wget": "n"},
		Snoozed: map[string]string{
			"cask:firefox": time.Now().Add(time.Hour).Format(time.RFC3339),
			"cask:old":     time.Now().Add(-time.Hour).Format(time.RFC3339),
		},
		History:   []store.HistoryEntry{{Name: "wget"}},
		FirstSeen: map[string]store.SeenVersion{"formula:wget": {Version: "1"}},
		Settings: store.Settings{
			CaskAppDir: "/Users/me/Apps", BrewfilePath: "/Users/me/Brewfile", IntelNoticeDismissed: true,
			AssistantOn: true, AssistantAgent: "claude", CoolOffDays: 3, DiscoverOff: true,
		},
	}
	d := DataFrom(u, nil, nil)
	if len(d.Favorites) != 1 || d.Favorites[0] != "formula:wget" || len(d.Held) != 1 || d.Pins == nil || d.Services == nil {
		t.Errorf("data = %+v", d)
	}
	raw, _ := json.Marshal(d)
	for _, secret := range []string{"/Users/me", "claude", "history", "Dismissed"} {
		if strings.Contains(string(raw), secret) {
			t.Errorf("the data holds %q: %s", secret, raw)
		}
	}
	if d.Settings.CoolOffDays != 3 || !d.Settings.DiscoverOff {
		t.Errorf("settings = %+v", d.Settings)
	}
}

func TestThisArch(t *testing.T) {
	if ThisArch("amd64") != "x86_64" || ThisArch("arm64") != "arm64" {
		t.Error("arch names")
	}
}
