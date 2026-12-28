package brew

import (
	"context"
	"reflect"
	"strings"
	"testing"
)

func TestParseInstallPlan(t *testing.T) {
	out := `==> Downloading https://ghcr.io/v2/homebrew/core/zbar/manifests/sha256:abc
Already downloaded: /x/zbar.bottle_manifest.json
==> Would install 1 formula:
zbar 0.23.95 (324.7KB)
==> Would install 2 dependencies for zbar:
liblqr 0.4.3
openssl@3 3.5.10_1 (10.8MB)
==> Would install 1 cask:
firefox
`
	got, ok := ParseInstallPlan(out)
	want := []PlannedInstall{
		{Name: "zbar", Version: "0.23.95", Size: "324.7KB"},
		{Name: "liblqr", Version: "0.4.3", Dependency: true},
		{Name: "openssl@3", Version: "3.5.10_1", Size: "10.8MB", Dependency: true},
		{Name: "firefox", IsCask: true},
	}
	if !ok || !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, %v", got, ok)
	}
}

func TestParseInstallPlanSingleDependency(t *testing.T) {
	got, ok := ParseInstallPlan("==> Would install 1 dependency for tool:\nlibfoo 1.0 (2KB)\n")
	if !ok || len(got) != 1 || !got[0].Dependency || got[0].IsCask {
		t.Errorf("got %+v, %v", got, ok)
	}
}

func TestParseInstallPlanNothingToInstall(t *testing.T) {
	// Everything's installed already: brew warns and prints no plan.
	for _, out := range []string{"", "Warning: zbar 0.23.95 is already installed and up-to-date.\n"} {
		got, ok := ParseInstallPlan(out)
		if !ok || len(got) != 0 {
			t.Errorf("%q: got %+v, %v", out, got, ok)
		}
	}
}

func TestParseInstallPlanRefusesWhatItCantRead(t *testing.T) {
	for name, out := range map[string]string{
		"too few":      "==> Would install 2 formulae:\nzbar 1\n",
		"next heading": "==> Would install 2 formulae:\nzbar 1\n==> Would install 1 cask:\nfirefox\n",
		"heading cut":  "==> Would install 1 formula:\n==> Would install 1 cask:\nfirefox\n",
	} {
		if got, ok := ParseInstallPlan(out); ok {
			t.Errorf("%s was read as %+v", name, got)
		}
	}
}

func TestPlanInstallAsksBrewForEachKind(t *testing.T) {
	fakeBrewScript(t, `case "$*" in
"install --dry-run --formula zbar") printf '==> Would install 1 formula:\nzbar 1.0 (1KB)\n==> Would install 1 dependency for zbar:\nliblqr 2\n' ;;
"install --dry-run --cask firefox") printf '==> Would install 1 cask:\nfirefox\n' ;;
*) echo "wrong args: $*" >&2; exit 1 ;;
esac
`)
	got, err := PlanInstall(context.Background(), []string{"zbar"}, []string{"firefox"})
	if err != nil || len(got.Packages) != 3 || got.Packages[1].Name != "liblqr" || !got.Packages[2].IsCask {
		t.Errorf("got %+v, %v", got, err)
	}
	if got, err := PlanInstall(context.Background(), nil, nil); err != nil || len(got.Packages) != 0 {
		t.Errorf("nothing: %+v, %v", got, err)
	}
}

func TestPlanInstallErrors(t *testing.T) {
	if _, err := PlanInstall(context.Background(), []string{"--force"}, nil); err == nil {
		t.Error("took a flag as a name")
	}
	fakeBrewScript(t, "echo 'Error: No available formula' >&2; exit 1\n")
	if _, err := PlanInstall(context.Background(), []string{"nope"}, nil); err == nil || !strings.Contains(err.Error(), "No available formula") {
		t.Errorf("err = %v", err)
	}
	fakeBrewScript(t, "echo '==> Would install 3 formulae:'\n")
	if _, err := PlanInstall(context.Background(), []string{"x"}, nil); err == nil || !strings.Contains(err.Error(), "can read") {
		t.Errorf("err = %v", err)
	}
}

func TestParseBrewSizePublic(t *testing.T) {
	for in, want := range map[string]int64{"324.7KB": 324700, "10.8MB": 10800000, "2GB": 2000000000, "12B": 12} {
		if got, ok := ParseBrewSize(in); !ok || got != want {
			t.Errorf("ParseBrewSize(%q) = %d, %v", in, got, ok)
		}
	}
	for _, in := range []string{"", "huge", "0B"} {
		if _, ok := ParseBrewSize(in); ok {
			t.Errorf("ParseBrewSize(%q) was accepted", in)
		}
	}
}
