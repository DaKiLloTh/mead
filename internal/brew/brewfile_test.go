package brew

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const brewfileFixture = `# my tools
tap "homebrew/bundle"
tap "hashicorp/tap", "https://example.com/tap.git" # custom remote

brew "wget"
brew 'jq', args: ["HEAD"], link: false
brew "hashicorp/tap/terraform",
  restart_service: :changed
# editors
cask "visual-studio-code"
cask "firefox", greedy: true
mas "Xcode", id: 497799835
vscode "ms-python.python"
`

func TestParseBrewfile(t *testing.T) {
	got := ParseBrewfile(brewfileFixture)
	want := []struct{ kind, name string }{
		{"tap", "homebrew/bundle"}, {"tap", "hashicorp/tap"}, {"brew", "wget"}, {"brew", "jq"},
		{"brew", "hashicorp/tap/terraform"}, {"cask", "visual-studio-code"}, {"cask", "firefox"},
		{"mas", "Xcode"}, {"vscode", "ms-python.python"},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d entries, want %d: %+v", len(got), len(want), got)
	}
	for i, w := range want {
		if got[i].Kind != w.kind || got[i].Name != w.name {
			t.Errorf("entry %d = %s %q, want %s %q", i, got[i].Kind, got[i].Name, w.kind, w.name)
		}
	}
	if tf := got[4]; tf.End != tf.Start+1 {
		t.Errorf("terraform spans %d..%d, want two lines", tf.Start, tf.End)
	}
}

func TestParseBrewfileIgnoresCommentsAndJunk(t *testing.T) {
	if got := ParseBrewfile("# brew \"nope\"\n\nputs 'hi'\n"); len(got) != 0 {
		t.Errorf("got %+v", got)
	}
	if got := ParseBrewfile("brew(\"wget\")\r\ncask \"x\"\r\n"); len(got) != 2 {
		t.Errorf("parens and CRLF: got %+v", got)
	}
	if got := ParseBrewfile(""); len(got) != 0 {
		t.Errorf("empty: got %+v", got)
	}
}

func TestAddToBrewfile(t *testing.T) {
	out, changed, err := AddToBrewfile(brewfileFixture, "brew", "ripgrep")
	if err != nil || !changed {
		t.Fatalf("err=%v changed=%v", err, changed)
	}
	lines := strings.Split(out, "\n")
	idx := -1
	for i, l := range lines {
		if l == `brew "ripgrep"` {
			idx = i
		}
	}
	// It goes after the last brew entry, which is the two-line terraform one.
	if idx < 0 || lines[idx-1] != "  restart_service: :changed" {
		t.Fatalf("ripgrep not placed after last brew:\n%s", out)
	}
	if !strings.Contains(out, "# my tools") || !strings.Contains(out, "# editors") || !strings.Contains(out, "# custom remote") {
		t.Errorf("comments lost:\n%s", out)
	}
	if strings.Replace(out, "brew \"ripgrep\"\n", "", 1) != brewfileFixture {
		t.Errorf("something besides the new line changed:\n%s", out)
	}
}

func TestAddToBrewfileNewKindAndEmpty(t *testing.T) {
	out, changed, err := AddToBrewfile("brew \"wget\"\n", "cask", "firefox")
	if err != nil || !changed || out != "brew \"wget\"\n\ncask \"firefox\"\n" {
		t.Errorf("got %q %v %v", out, changed, err)
	}
	out, _, _ = AddToBrewfile("", "brew", "wget")
	if out != "brew \"wget\"\n" {
		t.Errorf("empty file: %q", out)
	}
	out, _, _ = AddToBrewfile("brew \"wget\"", "brew", "jq")
	if out != "brew \"wget\"\nbrew \"jq\"\n" {
		t.Errorf("no trailing newline: %q", out)
	}
}

func TestAddToBrewfileAlreadyThereOrBad(t *testing.T) {
	out, changed, err := AddToBrewfile(brewfileFixture, "brew", "WGET")
	if err != nil || changed || out != brewfileFixture {
		t.Errorf("duplicate: changed=%v err=%v", changed, err)
	}
	if _, _, err := AddToBrewfile(brewfileFixture, "brew", `a"b`); err == nil {
		t.Error("quote in name should fail")
	}
	if _, _, err := AddToBrewfile(brewfileFixture, "brew", " "); err == nil {
		t.Error("blank name should fail")
	}
	if _, _, err := AddToBrewfile(brewfileFixture, "bogus", "x"); err == nil {
		t.Error("unknown kind should fail")
	}
}

func TestRemoveFromBrewfile(t *testing.T) {
	out, ok, _ := RemoveFromBrewfile(brewfileFixture, "brew", "hashicorp/tap/terraform")
	if !ok || strings.Contains(out, "terraform") || strings.Contains(out, "restart_service") {
		t.Fatalf("multi-line entry not removed:\n%s", out)
	}
	if !strings.Contains(out, "# editors") || !strings.Contains(out, `brew "wget"`) {
		t.Errorf("neighbours lost:\n%s", out)
	}
	out, ok, _ = RemoveFromBrewfile(brewfileFixture, "cask", "firefox")
	if !ok || strings.Contains(out, "firefox") {
		t.Errorf("cask not removed:\n%s", out)
	}
	if _, ok, _ := RemoveFromBrewfile(brewfileFixture, "cask", "wget"); ok {
		t.Error("a formula must not match a cask removal")
	}
	if out, ok, _ := RemoveFromBrewfile("brew \"wget\"\n", "brew", "wget"); !ok || out != "" {
		t.Errorf("last entry: %q %v", out, ok)
	}
	if out, ok, _ := RemoveFromBrewfile(brewfileFixture, "brew", "nothere"); ok || out != brewfileFixture {
		t.Error("missing entry should change nothing")
	}
}

func TestBrewfileHas(t *testing.T) {
	e := ParseBrewfile(brewfileFixture)
	if !BrewfileHas(e, "hashicorp/tap/terraform", false) || !BrewfileHas(e, "firefox", true) {
		t.Error("should find terraform and firefox")
	}
	if BrewfileHas(e, "firefox", false) || BrewfileHas(e, "nothere", false) {
		t.Error("should not find those")
	}
}

func TestDiffBrewfile(t *testing.T) {
	pkgs := []BrewPackage{
		{Name: "wget", FullName: "wget", InstalledOnRequest: true},
		{Name: "terraform", FullName: "hashicorp/tap/terraform", Tap: "hashicorp/tap", InstalledOnRequest: true},
		{Name: "openssl@3", InstalledAsDependency: true},
		{Name: "ripgrep", Tap: "homebrew/core", InstalledOnRequest: true},
		{Name: "firefox", IsCask: true},
		{Name: "iterm2", IsCask: true},
	}
	d := DiffBrewfile(ParseBrewfile(brewfileFixture), pkgs, []string{"Homebrew/bundle"})
	names := func() (a []string) {
		for _, e := range d.NotInstalled {
			a = append(a, e.Kind+":"+e.Name)
		}
		return
	}()
	if strings.Join(names, ",") != "tap:hashicorp/tap,brew:jq,cask:visual-studio-code" {
		t.Errorf("notInstalled = %v", names)
	}
	if len(d.NotInFile) != 2 || d.NotInFile[0].Name != "iterm2" || !d.NotInFile[0].IsCask || d.NotInFile[1].Name != "ripgrep" || d.NotInFile[1].Tap != "homebrew/core" {
		t.Errorf("notInFile = %+v", d.NotInFile)
	}
	if d.InSync != 4 || d.Other != 2 {
		t.Errorf("inSync=%d other=%d", d.InSync, d.Other)
	}
}

func TestDefaultBrewfilePath(t *testing.T) {
	env := func(m map[string]string) func(string) string { return func(k string) string { return m[k] } }
	none := func(string) bool { return false }
	cases := []struct {
		name   string
		env    map[string]string
		exists func(string) bool
		want   string
	}{
		{"plain default", nil, none, "/h/.Brewfile"},
		{"HOMEBREW_BUNDLE_FILE is ignored", map[string]string{"HOMEBREW_BUNDLE_FILE": "./Brewfile"}, none, "/h/.Brewfile"},
		{"global var beats the other", map[string]string{"HOMEBREW_BUNDLE_FILE": "x", "HOMEBREW_BUNDLE_FILE_GLOBAL": "~/x/Brewfile"}, none, "/h/x/Brewfile"},
		{"user config home", map[string]string{"HOMEBREW_USER_CONFIG_HOME": "/u"}, none, "/u/Brewfile"},
		{"existing ~/.Brewfile beats user config home default", map[string]string{"HOMEBREW_USER_CONFIG_HOME": "/u"}, func(p string) bool { return p == "/h/.Brewfile" }, "/h/.Brewfile"},
		{"global var", map[string]string{"HOMEBREW_BUNDLE_FILE_GLOBAL": "/g/Brewfile"}, none, "/g/Brewfile"},
		{"xdg when none exist", map[string]string{"XDG_CONFIG_HOME": "/c"}, none, "/c/homebrew/Brewfile"},
		{"existing ~/.homebrew", nil, func(p string) bool { return p == "/h/.homebrew/Brewfile" }, "/h/.homebrew/Brewfile"},
		{"existing ~/.Brewfile beats xdg default", map[string]string{"XDG_CONFIG_HOME": "/c"}, func(p string) bool { return p == "/h/.Brewfile" }, "/h/.Brewfile"},
	}
	for _, c := range cases {
		if got := DefaultBrewfilePath(env(c.env), "/h", c.exists); got != c.want {
			t.Errorf("%s: got %s, want %s", c.name, got, c.want)
		}
	}
}

func TestWriteBrewfileAtomic(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "Brewfile")
	if err := os.WriteFile(file, []byte("old"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := WriteBrewfileAtomic(file, "new\n"); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(file); string(b) != "new\n" {
		t.Errorf("content %q", b)
	}
	if st, _ := os.Stat(file); st.Mode().Perm() != 0o600 {
		t.Errorf("mode %v", st.Mode())
	}
	link := filepath.Join(dir, "link")
	if err := os.Symlink(file, link); err != nil {
		t.Fatal(err)
	}
	if err := WriteBrewfileAtomic(link, "via link\n"); err != nil {
		t.Fatal(err)
	}
	if st, _ := os.Lstat(link); st.Mode()&os.ModeSymlink == 0 {
		t.Error("symlink was replaced")
	}
	if b, _ := os.ReadFile(file); string(b) != "via link\n" {
		t.Errorf("target content %q", b)
	}
	if err := WriteBrewfileAtomic(filepath.Join(dir, "new", "Brewfile"), "x"); err == nil {
		t.Error("missing folder should fail")
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 2 {
		t.Errorf("temp files left: %v", entries)
	}
}

func TestAddTapGoesFirst(t *testing.T) {
	out, _, _ := AddToBrewfile("# mine\nbrew \"wget\"\n", "tap", "a/b")
	if out != "# mine\ntap \"a/b\"\n\nbrew \"wget\"\n" {
		t.Errorf("got %q", out)
	}
}

func TestAddToBrewfileRefusesRubyAndBadNames(t *testing.T) {
	for _, tc := range []struct{ kind, name string }{
		{"brew", "x#{`touch /tmp/pwned`}"},
		{"brew", "x#{1}"},
		{"cask", "a\\b"},
		{"brew", "a$b"},
		{"brew", "a$(id)"},
		{"brew", "a\x00b"},
		{"brew", "a b"},
		{"brew", "../x"},
		{"brew", "-x"},
		{"tap", "nouser"},
		{"tap", "a/b/c"},
		{"tap", "../b"},
		{"tap", "a/b#{1}"},
		{"tap", "a/b c"},
		{"mas", "x#{1}"},
		{"vscode", "a$b"},
	} {
		if out, changed, err := AddToBrewfile("", tc.kind, tc.name); err == nil || changed || out != "" {
			t.Errorf("%s %q was accepted: %q, %v, %v", tc.kind, tc.name, out, changed, err)
		}
	}
	for _, tc := range []struct{ kind, name string }{
		{"brew", "wget"}, {"brew", "python@3.12"}, {"brew", "hashicorp/tap/terraform"}, {"cask", "visual-studio-code"}, {"tap", "hashicorp/tap"}, {"tap", "user/homebrew-x"},
	} {
		if _, _, err := AddToBrewfile("", tc.kind, tc.name); err != nil {
			t.Errorf("%s %q refused: %v", tc.kind, tc.name, err)
		}
	}
}

// A link that points nowhere is refused: writing would replace the link or
// create a file the user never chose.
func TestWriteBrewfileAtomicRefusesADanglingLink(t *testing.T) {
	dir := t.TempDir()
	link := filepath.Join(dir, "Brewfile")
	target := filepath.Join(dir, "gone", "Brewfile")
	if err := os.Symlink(target, link); err != nil {
		t.Fatal(err)
	}
	if err := WriteBrewfileAtomic(link, "brew \"x\"\n"); err == nil {
		t.Fatal("wrote through a dangling link")
	}
	if st, err := os.Lstat(link); err != nil || st.Mode()&os.ModeSymlink == 0 {
		t.Errorf("the link was replaced: %v", err)
	}
	if _, err := os.Stat(target); err == nil {
		t.Error("the target was created")
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Errorf("temp files left: %v", entries)
	}
}

func TestParseBrewfileMultiLineForms(t *testing.T) {
	text := "brew \"foo\", args: {\n  HEAD: true,\n  note: \"a } b\" # }\n}\nbrew \"bar\"\n" +
		"cask \"x\", args: [\n  \"one\",\n  \"two\"\n]\n" +
		"brew \"blk\" do |f|\n  puts f\nend\n" +
		"brew \"last\"\n"
	e := ParseBrewfile(text)
	want := []struct {
		name       string
		start, end int
	}{{"foo", 0, 3}, {"bar", 4, 4}, {"x", 5, 8}, {"blk", 9, 11}, {"last", 12, 12}}
	if len(e) != len(want) {
		t.Fatalf("entries %+v", e)
	}
	for i, w := range want {
		if e[i].Name != w.name || e[i].Start != w.start || e[i].End != w.end || e[i].Unclear {
			t.Errorf("entry %d = %+v, want %+v", i, e[i], w)
		}
	}
}

func TestRemoveFromBrewfileMultiLine(t *testing.T) {
	text := "tap \"a/b\"\nbrew \"foo\", args: {\n  HEAD: true\n}\nbrew \"bar\"\ncask \"x\", args: [\n  \"one\"\n]\ncask \"y\"\n"
	out, ok, err := RemoveFromBrewfile(text, "brew", "foo")
	if err != nil || !ok || out != "tap \"a/b\"\nbrew \"bar\"\ncask \"x\", args: [\n  \"one\"\n]\ncask \"y\"\n" {
		t.Errorf("hash entry: %q %v %v", out, ok, err)
	}
	out, ok, err = RemoveFromBrewfile(text, "cask", "x")
	if err != nil || !ok || out != "tap \"a/b\"\nbrew \"foo\", args: {\n  HEAD: true\n}\nbrew \"bar\"\ncask \"y\"\n" {
		t.Errorf("array entry: %q %v %v", out, ok, err)
	}
	out, ok, err = RemoveFromBrewfile("brew \"d\" do\n  x\nend\nbrew \"e\"\n", "brew", "d")
	if err != nil || !ok || out != "brew \"e\"\n" {
		t.Errorf("do block: %q %v %v", out, ok, err)
	}
}

func TestBrewfileEditRefusesWhatItCannotRead(t *testing.T) {
	for _, text := range []string{
		"brew \"foo\", args: {\n  HEAD: true\nbrew \"bar\"\n", // never closes
		"brew \"foo\", note: \"open\n  brew \"bar\"\n",        // string never closes
		"brew \"foo\", args: }\n",                             // closes more than it opened
	} {
		if out, ok, err := RemoveFromBrewfile(text, "brew", "foo"); err == nil || ok || out != text {
			t.Errorf("remove should refuse %q: %q %v %v", text, out, ok, err)
		}
		if out, ok, err := AddToBrewfile(text, "brew", "new"); err == nil || ok || out != text {
			t.Errorf("add should refuse %q: %q %v %v", text, out, ok, err)
		}
	}
}

func TestBrewfileNamesMatchInFull(t *testing.T) {
	text := "brew \"a/b/node\"\nbrew \"node\"\nbrew \"homebrew/core/wget\"\n"
	out, ok, _ := RemoveFromBrewfile(text, "brew", "node")
	if !ok || out != "brew \"a/b/node\"\nbrew \"homebrew/core/wget\"\n" {
		t.Errorf("removing node touched the tap's node: %q", out)
	}
	out, ok, _ = RemoveFromBrewfile(text, "brew", "a/b/node")
	if !ok || out != "brew \"node\"\nbrew \"homebrew/core/wget\"\n" {
		t.Errorf("removing a/b/node: %q", out)
	}
	if out, ok, _ := RemoveFromBrewfile(text, "brew", "wget"); !ok || strings.Contains(out, "wget") {
		t.Errorf("wget should match homebrew/core/wget: %q", out)
	}
	if _, added, _ := AddToBrewfile(text, "brew", "wget"); added {
		t.Error("wget is already listed as homebrew/core/wget")
	}
	e := ParseBrewfile("brew \"hashicorp/tap/terraform\"\n")
	if BrewfileHas(e, "hashicorp/tap/terraform", false) {
		t.Error("a core terraform is not the tap's")
	}
	d := DiffBrewfile(e, []BrewPackage{{Name: "terraform", InstalledOnRequest: true, Tap: "homebrew/core"}}, nil)
	if d.InSync != 0 || len(d.NotInstalled) != 1 || len(d.NotInFile) != 1 {
		t.Errorf("core terraform must not satisfy the tap entry: %+v", d)
	}
}

func TestBrewfileEditKeepsCRLF(t *testing.T) {
	text := "brew \"a\"\r\nbrew \"b\"\r\n"
	out, _, _ := AddToBrewfile(text, "brew", "c")
	if out != "brew \"a\"\r\nbrew \"b\"\r\nbrew \"c\"\r\n" {
		t.Errorf("add: %q", out)
	}
	out, _, _ = RemoveFromBrewfile(text, "brew", "a")
	if out != "brew \"b\"\r\n" {
		t.Errorf("remove: %q", out)
	}
}

func TestQualifiedName(t *testing.T) {
	for _, c := range [][3]string{{"wget", "", "wget"}, {"wget", "homebrew/core", "wget"}, {"f", "homebrew/cask", "f"}, {"terraform", "hashicorp/tap", "hashicorp/tap/terraform"}, {"hashicorp/tap/terraform", "hashicorp/tap", "hashicorp/tap/terraform"}} {
		if got := QualifiedName(c[0], c[1]); got != c[2] {
			t.Errorf("QualifiedName(%q,%q) = %q", c[0], c[1], got)
		}
	}
}
