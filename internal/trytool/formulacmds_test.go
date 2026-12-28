package trytool

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// formulaFixture is a fake Homebrew prefix with one installed formula.
func formulaFixture(t *testing.T, link ...string) (prefix, keg string) {
	t.Helper()
	prefix = t.TempDir()
	keg = filepath.Join(prefix, "opt", "tool")
	for _, d := range []string{"bin", "sbin"} {
		if err := os.MkdirAll(filepath.Join(keg, d), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(filepath.Join(prefix, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for _, f := range []string{"bin/tool", "bin/tool-extra", "sbin/tool-admin"} {
		if err := os.WriteFile(filepath.Join(keg, f), []byte("#!/bin/sh\n"), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(keg, "bin", "README"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, f := range link {
		if err := os.Symlink(filepath.Join(keg, f), filepath.Join(prefix, f)); err != nil {
			t.Fatal(err)
		}
	}
	return prefix, keg
}

func prefixesBrew(t *testing.T, installed, prefix, keg string) string {
	t.Helper()
	body := `if [ "$1" = --prefix ]; then if [ -n "$2" ]; then echo '` + keg + `'; else echo '` + prefix + `'; fi; exit 0; fi`
	path, _ := fakeBrew(t, installed, body)
	return path
}

func TestFormulaCommandsListsBinAndSbinWithLinks(t *testing.T) {
	prefix, keg := formulaFixture(t, "bin/tool", "sbin/tool-admin")
	r, _ := testRunner(t, prefixesBrew(t, "tool 1.0", prefix, keg))
	got := r.FormulaCommands(t.Context(), "tool")
	if !got.Installed || got.KegOnly || len(got.Commands) != 3 {
		t.Fatalf("got %+v", got)
	}
	names, onPath := []string{}, map[string]bool{}
	for _, c := range got.Commands {
		names = append(names, c.Name)
		onPath[c.Name] = c.OnPath
	}
	if !reflect.DeepEqual(names, []string{"tool", "tool-admin", "tool-extra"}) {
		t.Errorf("names = %v", names)
	}
	if !onPath["tool"] || !onPath["tool-admin"] || onPath["tool-extra"] {
		t.Errorf("onPath = %v", onPath)
	}
	for _, c := range got.Commands {
		switch c.Name {
		case "tool":
			if c.Line != "tool" {
				t.Errorf("line = %q", c.Line)
			}
		case "tool-extra":
			if c.Line != filepath.Join(keg, "bin", "tool-extra") || c.Path != c.Line {
				t.Errorf("unlinked line = %q, path %q", c.Line, c.Path)
			}
		}
	}
}

func TestFormulaCommandsKegOnly(t *testing.T) {
	prefix, keg := formulaFixture(t)
	r, _ := testRunner(t, prefixesBrew(t, "tool 1.0", prefix, keg))
	got := r.FormulaCommands(t.Context(), "tool")
	if !got.KegOnly || len(got.Commands) != 3 {
		t.Fatalf("got %+v", got)
	}
}

func TestFormulaCommandsQuotesAPathWithSpaces(t *testing.T) {
	root := filepath.Join(t.TempDir(), "my prefix")
	if err := os.MkdirAll(filepath.Join(root, "bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "bin", "x"), []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	got := commandsIn(root, "")
	if len(got.Commands) != 1 || got.Commands[0].Line != "'"+filepath.Join(root, "bin", "x")+"'" || !got.KegOnly {
		t.Errorf("got %+v", got)
	}
}

func TestFormulaCommandsForAFormulaThatIsNotInstalled(t *testing.T) {
	prefix, keg := formulaFixture(t)
	r, _ := testRunner(t, prefixesBrew(t, "", prefix, keg))
	got := r.FormulaCommands(t.Context(), "tool")
	if got.Installed || len(got.Commands) != 0 || got.Commands == nil {
		t.Errorf("got %+v", got)
	}
}

func TestFormulaCommandLineOnlyAnswersForItsOwnCommands(t *testing.T) {
	prefix, keg := formulaFixture(t, "bin/tool")
	r, _ := testRunner(t, prefixesBrew(t, "tool 1.0", prefix, keg))
	if got := r.FormulaCommandLine(t.Context(), "tool", "tool"); got != "tool" {
		t.Errorf("line = %q", got)
	}
	for _, bad := range []string{"rm", "tool; rm -rf ~", "../x", ""} {
		if got := r.FormulaCommandLine(t.Context(), "tool", bad); got != "" {
			t.Errorf("%q gave %q", bad, got)
		}
	}
}
