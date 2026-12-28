package trytool

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestChoose(t *testing.T) {
	for _, c := range []struct {
		formula string
		exes    []string
		want    string
		guessed bool
	}{
		{"ripgrep", []string{"rg"}, "rg", false},
		{"jq", []string{"jq", "jq-extra"}, "jq", false},
		{"binutils", []string{"objdump", "ar"}, "ar", false},
		{"httpie", []string{"https", "http", "httpie"}, "http", false},
		{"ripgrep", nil, "rg", true},
		{"mystery", nil, "mystery", true},
	} {
		got := Choose(c.formula, c.exes)
		if got.Default != c.want || got.Guessed != c.guessed {
			t.Errorf("Choose(%q, %v) = %+v, want %q guessed=%v", c.formula, c.exes, got, c.want, c.guessed)
		}
	}
}

func TestChooseSortsTheList(t *testing.T) {
	got := Choose("x", []string{"b", "a"})
	if !reflect.DeepEqual(got.Commands, []string{"a", "b"}) {
		t.Errorf("commands = %v", got.Commands)
	}
}

// prefixBrew is a brew that is installed, and whose prefix is prefix.
func prefixBrew(t *testing.T, installed, prefix string) string {
	t.Helper()
	body := `if [ "$1" = --prefix ]; then echo '` + prefix + `'; exit 0; fi`
	path, _ := fakeBrew(t, installed, body)
	return path
}

func TestCommandsReadsTheInstalledFormulasBin(t *testing.T) {
	prefix := t.TempDir()
	bin := filepath.Join(prefix, "bin")
	if err := os.MkdirAll(bin, 0o755); err != nil {
		t.Fatal(err)
	}
	for name, mode := range map[string]os.FileMode{"rg": 0o755, "notes.txt": 0o644} {
		if err := os.WriteFile(filepath.Join(bin, name), []byte("#!/bin/sh\n"), mode); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Mkdir(filepath.Join(bin, "dir"), 0o755); err != nil {
		t.Fatal(err)
	}
	r, _ := testRunner(t, prefixBrew(t, "ripgrep 14", prefix))
	got := r.Commands(t.Context(), "ripgrep")
	if got.Default != "rg" || got.Guessed || !reflect.DeepEqual(got.Commands, []string{"rg"}) {
		t.Errorf("got %+v", got)
	}
}

func TestCommandsGuessesForAFormulaThatIsNotInstalled(t *testing.T) {
	r, _ := testRunner(t, prefixBrew(t, "", t.TempDir()))
	got := r.Commands(t.Context(), "httpie")
	if got.Default != "http" || got.Guessed || len(got.Commands) != 0 {
		t.Errorf("known: %+v", got)
	}
	got = r.Commands(t.Context(), "mystery")
	if got.Default != "mystery" || !got.Guessed {
		t.Errorf("unknown: %+v", got)
	}
}

func TestCommandsFallsBackWhenBinCannotBeRead(t *testing.T) {
	r, _ := testRunner(t, prefixBrew(t, "x 1", filepath.Join(t.TempDir(), "missing")))
	got := r.Commands(t.Context(), "fd")
	if got.Default != "fd" || len(got.Commands) != 0 {
		t.Errorf("got %+v", got)
	}
	r.BrewPath = func() (string, error) { return "", os.ErrNotExist }
	if got := r.Commands(t.Context(), "ripgrep"); got.Default != "rg" {
		t.Errorf("without brew: %+v", got)
	}
}
