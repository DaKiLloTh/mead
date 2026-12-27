package brew

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestMigrateArgs(t *testing.T) {
	got, err := MigrateArgs("python-certifi", false)
	if err != nil || !reflect.DeepEqual(got, []string{"migrate", "--formula", "python-certifi"}) {
		t.Errorf("formula: %v, %v", got, err)
	}
	got, err = MigrateArgs("google-cloud-sdk", true)
	if err != nil || !reflect.DeepEqual(got, []string{"migrate", "--cask", "google-cloud-sdk"}) {
		t.Errorf("cask: %v, %v", got, err)
	}
	for _, bad := range []string{"", "-f", "--force", "a b", "../x", "a;rm", "$(x)"} {
		if _, err := MigrateArgs(bad, false); err == nil {
			t.Errorf("%q should be rejected", bad)
		}
	}
}

func mkdirs(t *testing.T, paths ...string) {
	t.Helper()
	for _, p := range paths {
		if err := os.MkdirAll(p, 0o755); err != nil {
			t.Fatal(err)
		}
	}
}

func TestMarkRenamed(t *testing.T) {
	root := t.TempDir()
	cellar, caskroom := filepath.Join(root, "Cellar"), filepath.Join(root, "Caskroom")
	// certifi: still installed as python-certifi, so it needs a move.
	mkdirs(t, filepath.Join(cellar, "python-certifi", "2024.1"))
	// pydantic: Homebrew already migrated it (the old name is a symlink).
	mkdirs(t, filepath.Join(cellar, "pydantic", "2.0"))
	if err := os.Symlink("pydantic", filepath.Join(cellar, "pydantic-core")); err != nil {
		t.Fatal(err)
	}
	// rustup: the old rack is empty, so there is nothing to move.
	mkdirs(t, filepath.Join(cellar, "rustup-init"))
	// glib: both racks have kegs, which Homebrew doesn't treat as needing migration.
	mkdirs(t, filepath.Join(cellar, "glib-utils", "1"), filepath.Join(cellar, "glib", "2"))
	// gcloud-cli is a cask still in the old Caskroom directory.
	mkdirs(t, filepath.Join(caskroom, "google-cloud-sdk", "500.0"))

	pkgs := []BrewPackage{
		{Name: "certifi", Installed: true, OldNames: []string{"python-certifi"}},
		{Name: "pydantic", Installed: true, OldNames: []string{"pydantic-core"}},
		{Name: "rustup", Installed: true, OldNames: []string{"rustup-init"}},
		{Name: "glib", Installed: true, OldNames: []string{"glib-utils"}},
		{Name: "jq", Installed: true},
		{Name: "gcloud-cli", IsCask: true, Installed: true, OldNames: []string{"google-cloud-sdk"}},
		// The cask directory name is checked in the Caskroom, not the Cellar.
		{Name: "other", IsCask: true, Installed: true, OldNames: []string{"python-certifi"}},
		{Name: "unsafe", Installed: true, OldNames: []string{"../escape", "-f"}},
		{Name: "notinstalled", Installed: false, OldNames: []string{"python-certifi"}},
	}
	markRenamed(pkgs, cellar, caskroom)
	want := map[string]string{"certifi": "python-certifi", "gcloud-cli": "google-cloud-sdk"}
	for _, p := range pkgs {
		if p.RenamedFrom != want[p.Name] {
			t.Errorf("%s: RenamedFrom = %q, want %q", p.Name, p.RenamedFrom, want[p.Name])
		}
	}
}

// Trimmed from `brew info --json=v2 --installed` on Homebrew 7.0.22.
const renamedInfoJSON = `{"formulae":[{"name":"certifi","full_name":"certifi","tap":"homebrew/core","oldnames":["python-certifi"],"installed":[{"version":"2024.1","time":1}]},
{"name":"jq","full_name":"jq","tap":"homebrew/core","oldnames":[],"installed":[{"version":"1.8"}]}],
"casks":[{"token":"gcloud-cli","full_token":"gcloud-cli","tap":"homebrew/cask","old_tokens":["google-cloud-sdk"],"installed":"500.0"}]}`

func TestListInstalledFlagsRenamed(t *testing.T) {
	root := t.TempDir()
	mkdirs(t, filepath.Join(root, "Cellar", "python-certifi", "2024.1"), filepath.Join(root, "Caskroom", "google-cloud-sdk", "500.0"))
	fakeBrewScript(t, `case "$1" in
--prefix) echo "`+root+`" ;;
info) cat <<'EOF'
`+renamedInfoJSON+`
EOF
;;
*) echo "unexpected: $*" >&2; exit 1 ;;
esac`)
	pkgs, err := ListInstalled(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, p := range pkgs {
		got[p.Name] = p.RenamedFrom
	}
	want := map[string]string{"certifi": "python-certifi", "jq": "", "gcloud-cli": "google-cloud-sdk"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestListInstalledWithoutPrefixStillLists(t *testing.T) {
	fakeBrewScript(t, `case "$1" in
--prefix) exit 1 ;;
info) cat <<'EOF'
`+renamedInfoJSON+`
EOF
;;
esac`)
	pkgs, err := ListInstalled(context.Background())
	if err != nil || len(pkgs) != 3 {
		t.Fatalf("got %d packages, %v", len(pkgs), err)
	}
	for _, p := range pkgs {
		if p.RenamedFrom != "" || strings.Contains(p.Name, " ") {
			t.Errorf("unexpected %+v", p)
		}
	}
}
