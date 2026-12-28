package intelbrew

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// fakeIntel lays out an Intel Homebrew in a temporary folder, the way
// Homebrew leaves one: kegs with receipts, casks and taps.
func fakeIntel(t *testing.T) string {
	t.Helper()
	p := t.TempDir()
	write(t, filepath.Join(p, "bin/brew"), "#!/bin/sh\n")
	write(t, filepath.Join(p, "Cellar/wget/1.24.5/INSTALL_RECEIPT.json"), `{"installed_on_request":true,"poured_from_bottle":true,"source":{"tap":"homebrew/core"}}`)
	write(t, filepath.Join(p, "Cellar/wget/1.21/INSTALL_RECEIPT.json"), `{"installed_on_request":true}`)
	write(t, filepath.Join(p, "Cellar/libidn2/2.3.7/INSTALL_RECEIPT.json"), `{"installed_on_request":false,"installed_as_dependency":true}`)
	write(t, filepath.Join(p, "Cellar/oldone/0.1/INSTALL_RECEIPT.json"), `{"installed_as_dependency":true}`)
	write(t, filepath.Join(p, "Cellar/terraform/1.5.7/INSTALL_RECEIPT.json"), `{"installed_on_request":true,"poured_from_bottle":false,"source":{"tap":"Hashicorp/Tap"}}`)
	write(t, filepath.Join(p, "Cellar/noreceipt/2.0/bin/x"), "x")
	write(t, filepath.Join(p, "Cellar/bad name/1.0/x"), "x")
	write(t, filepath.Join(p, "Cellar/.hidden/1.0/x"), "x")
	write(t, filepath.Join(p, "Cellar/empty/.keep"), "")
	write(t, filepath.Join(p, "Cellar/README"), "not a keg")
	write(t, filepath.Join(p, "Caskroom/firefox/140.0/Firefox.app/x"), "x")
	write(t, filepath.Join(p, "Caskroom/.metadata/x"), "x")
	write(t, filepath.Join(p, "Caskroom/bad cask/1/x"), "x")
	write(t, filepath.Join(p, "Library/Taps/homebrew/homebrew-core/Formula/x.rb"), "x")
	write(t, filepath.Join(p, "Library/Taps/homebrew/homebrew-cask/x"), "x")
	write(t, filepath.Join(p, "Library/Taps/Hashicorp/homebrew-tap/x"), "x")
	write(t, filepath.Join(p, "Library/Taps/someone/not-a-tap/x"), "x")
	return p
}

func TestDetect(t *testing.T) {
	if Detect(t.TempDir()) {
		t.Error("an empty folder is not a Homebrew")
	}
	p := t.TempDir()
	write(t, filepath.Join(p, "bin/brew"), "#!/bin/sh\n")
	if !Detect(p) {
		t.Error("a prefix with bin/brew is a Homebrew")
	}
	q := t.TempDir()
	if err := os.MkdirAll(filepath.Join(q, "Homebrew"), 0o755); err != nil {
		t.Fatal(err)
	}
	if !Detect(q) {
		t.Error("a prefix with its Homebrew folder is a Homebrew")
	}
	// A folder called bin/brew is not a program.
	r := t.TempDir()
	if err := os.MkdirAll(filepath.Join(r, "bin/brew"), 0o755); err != nil {
		t.Fatal(err)
	}
	if Detect(r) {
		t.Error("a folder named brew is not a program")
	}
}

func TestReadNothingThere(t *testing.T) {
	s := Read(t.TempDir())
	if s.Found || len(s.Formulae) != 0 || s.Formulae == nil || s.Casks == nil || s.Taps == nil {
		t.Errorf("scan = %+v", s)
	}
}

func TestReadListsWhatIsInstalled(t *testing.T) {
	s := Read(fakeIntel(t))
	if !s.Found {
		t.Fatal("not found")
	}
	got := map[string]Formula{}
	for _, f := range s.Formulae {
		got[f.Name] = f
	}
	if f := got["wget"]; f.Version != "1.24.5" || !f.OnRequest || f.Built || f.Tap != "homebrew/core" {
		t.Errorf("wget = %+v", f)
	}
	if f := got["libidn2"]; f.OnRequest {
		t.Errorf("a dependency is on request: %+v", f)
	}
	if f := got["oldone"]; f.OnRequest {
		t.Errorf("an old receipt that says dependency is on request: %+v", f)
	}
	if f := got["terraform"]; !f.Built || f.Tap != "hashicorp/tap" {
		t.Errorf("terraform = %+v", f)
	}
	if f := got["noreceipt"]; !f.OnRequest || f.Tap != "homebrew/core" {
		t.Errorf("a keg with no receipt is taken as wanted: %+v", f)
	}
	for _, n := range []string{".hidden", "empty", "README"} {
		if _, ok := got[n]; ok {
			t.Errorf("%s listed", n)
		}
	}
	if len(s.Casks) != 2 || s.Casks[1].Name != "firefox" || s.Casks[1].Version != "140.0" {
		t.Errorf("casks = %+v", s.Casks)
	}
	if strings.Join(s.Taps, ",") != "hashicorp/tap" {
		t.Errorf("taps = %v (Homebrew's own and folders that aren't taps are left out)", s.Taps)
	}
}

func TestBrewfileHasWhatWasWanted(t *testing.T) {
	text := Read(fakeIntel(t)).Brewfile()
	for _, want := range []string{"tap \"hashicorp/tap\"", "brew \"wget\"", "brew \"hashicorp/tap/terraform\"", "brew \"noreceipt\"", "cask \"firefox\""} {
		if !strings.Contains(text, want) {
			t.Errorf("Brewfile lacks %s:\n%s", want, text)
		}
	}
	for _, not := range []string{"libidn2", "oldone", "bad name", "bad cask", "homebrew/core"} {
		if strings.Contains(text, not) {
			t.Errorf("Brewfile has %s:\n%s", not, text)
		}
	}
	if strings.Index(text, "tap ") > strings.Index(text, "brew ") || strings.Index(text, "brew ") > strings.Index(text, "cask ") {
		t.Errorf("order is taps, brews, casks:\n%s", text)
	}
}

func TestSizeAddsUpTheFoldersAnUninstallRemoves(t *testing.T) {
	p := fakeIntel(t)
	write(t, filepath.Join(p, "Cellar/big/1/file"), strings.Repeat("a", 5000))
	write(t, filepath.Join(p, "Homebrew/x"), strings.Repeat("b", 100))
	write(t, filepath.Join(p, "share/not-counted"), strings.Repeat("c", 9999))
	if err := os.Symlink(filepath.Join(p, "share/not-counted"), filepath.Join(p, "Cellar/big/link")); err != nil {
		t.Fatal(err)
	}
	n, err := Size(context.Background(), p)
	if err != nil || n < 5100 || n >= 9999+5100 {
		t.Errorf("size = %d, %v", n, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := Size(ctx, p); err == nil {
		t.Error("a cancelled size carried on")
	}
	if n, err := Size(context.Background(), t.TempDir()); err != nil || n != 0 {
		t.Errorf("empty prefix = %d, %v", n, err)
	}
}
