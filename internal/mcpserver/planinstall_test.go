package mcpserver

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/installpreview"
	"mead/internal/security"
	"mead/internal/store"
)

func TestPlanInstallTool(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	got, isErr := call(t, c, "plan_install", map[string]any{"name": "zbar"})
	if isErr || !strings.Contains(got, `"human": "1 KB"`) || len(f.planned) != 1 || f.planned[0].Name != "zbar" {
		t.Errorf("one package: %s, %v, %+v", got, isErr, f.planned)
	}
	// What isn't known is said, with the reason.
	got, _ = call(t, c, "plan_install", map[string]any{"packages": []map[string]any{{"name": "firefox", "cask": true}, {"name": "wget"}}})
	if !strings.Contains(got, "doesn't publish how much space") || len(f.planned) != 2 || !f.planned[0].Cask {
		t.Errorf("two packages: %s, %+v", got, f.planned)
	}
}

func TestPlanInstallRefusals(t *testing.T) {
	f := newFake()
	c := connect(t, f)
	many := []map[string]any{}
	for i := range MaxPackages + 1 {
		many = append(many, map[string]any{"name": "p" + string(rune('a'+i))})
	}
	for name, args := range map[string]map[string]any{
		"both":    {"name": "a", "packages": []map[string]any{{"name": "b"}}},
		"blank":   {"packages": []map[string]any{{"name": " "}}},
		"many":    {"packages": many},
		"nothing": {},
	} {
		if got, isErr := call(t, c, "plan_install", args); !isErr {
			t.Errorf("%s was answered: %s", name, got)
		}
	}
	f.perms.OtherTaps = false
	if got, isErr := call(t, c, "plan_install", map[string]any{"name": "someone/tap/x"}); !isErr || !strings.Contains(got, "tap") {
		t.Errorf("a tap: %s, %v", got, isErr)
	}
	f.perms.Tools["plan_install"] = false
	if got, isErr := call(t, c, "plan_install", map[string]any{"name": "a"}); !isErr || !strings.Contains(got, "plan_install") {
		t.Errorf("turned off: %s, %v", got, isErr)
	}
}

// package_info carries the preview of what isn't installed, as JSON an
// assistant can read.
func TestInstallPreviewInPackageInfoJSON(t *testing.T) {
	d := Details{Package: Package{Name: "zbar"}, InstallPreview: &installpreview.Preview{
		Items: []installpreview.Item{{Name: "zbar", Disk: installpreview.Bytes{Reason: "not published"}}},
	}}
	b, err := json.Marshal(d)
	if err != nil || !strings.Contains(string(b), `"installPreview"`) || !strings.Contains(string(b), `"reason":"not published"`) {
		t.Errorf("%s, %v", b, err)
	}
	b, _ = json.Marshal(Details{Package: Package{Name: "wget"}})
	if strings.Contains(string(b), "installPreview") {
		t.Errorf("an installed package has no preview: %s", b)
	}
}

func TestRealPlanInstallUsesItsPreviewer(t *testing.T) {
	var asked []installpreview.Target
	r := &Real{
		UserData: func() store.UserData { return store.UserData{Settings: store.Settings{PreviewLookupsOff: true}} },
		Previewer: &installpreview.Previewer{
			Plan: func(_ context.Context, f, c []string) (brew.InstallPlan, error) {
				for _, n := range f {
					asked = append(asked, installpreview.Target{Name: n})
				}
				for _, n := range c {
					asked = append(asked, installpreview.Target{Name: n, IsCask: true})
				}
				return brew.InstallPlan{}, errors.New("no plan")
			},
			Brew: func(context.Context, ...string) (string, error) { return "", errors.New("no brew") },
			Scan: func(context.Context, []brew.BrewPackage) ([]security.VulnResult, error) { return nil, nil },
		},
	}
	got, err := r.PlanInstall(t.Context(), []PackageRef{{Name: "zbar"}, {Name: "firefox", Cask: true}})
	if err != nil || len(got.Items) != 2 || got.PlanReason != "no plan" || len(asked) != 2 || !asked[1].IsCask {
		t.Errorf("got %+v, %v, asked %+v", got, err, asked)
	}
	if _, err := r.PlanInstall(t.Context(), []PackageRef{{Name: "--force"}}); err == nil {
		t.Error("took a flag as a name")
	}
	if r.previewer() != r.Previewer {
		t.Error("the previewer was replaced")
	}
	// Without a previewer given, one follows the user's size-lookup choice.
	own := &Real{UserData: func() store.UserData { return store.UserData{Settings: store.Settings{PreviewLookupsOff: true}} }}
	if p := own.previewer(); p.Lookups == nil || p.Lookups() {
		t.Error("the default previewer ignores the setting")
	}
}
