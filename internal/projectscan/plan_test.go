package projectscan

import (
	"context"
	"strings"
	"testing"

	"mead/internal/brew"
	"mead/internal/setupcheck"
)

// formulae Homebrew has, as far as these tests care.
func exists(names ...string) func(string) bool {
	set := map[string]bool{}
	for _, n := range names {
		set[n] = true
	}
	return func(n string) bool { return set[n] }
}

var coreFormulae = []string{"node", "node@20", "node@22", "python@3.12", "python@3.13", "python", "ruby", "ruby@3.3", "go", "rust", "rustup", "pnpm", "yarn",
	"postgresql@16", "postgresql@17", "redis", "libpq", "jq", "wget", "golangci-lint", "protobuf", "uv", "poetry", "terraform", "openjdk", "openjdk@21"}

func plan(t *testing.T, files map[string]string, env Env) *Plan {
	t.Helper()
	res := scan(t, files)
	if env.Exists == nil {
		env.Exists = exists(coreFormulae...)
	}
	if env.Installed == nil {
		env.Installed = map[string]string{}
	}
	return Build(res, env)
}

func item(t *testing.T, p *Plan, tool string) Item {
	t.Helper()
	for _, it := range p.Items {
		if it.Tool == tool {
			return it
		}
	}
	t.Fatalf("no %s in %+v", tool, p.Items)
	return Item{}
}

func TestNodeNotInstalled(t *testing.T) {
	p := plan(t, nodeRepo, Env{})
	n := item(t, p, "node")
	// .nvmrc (22.11.0) outranks package.json's range.
	if n.Status != StatusInstall || n.Formula != "node@22" || !n.Versioned || n.Wanted != "22.11.0" || !n.Selected {
		t.Errorf("node = %+v", n)
	}
	if len(n.Sources) != 3 {
		t.Errorf("sources = %+v", n.Sources)
	}
	if pn := item(t, p, "pnpm"); pn.Status != StatusInstall || pn.Formula != "pnpm" || !pn.Selected {
		t.Errorf("pnpm = %+v", pn)
	}
	if !strings.Contains(p.Brewfile, `brew "node@22"`) || !strings.Contains(p.Brewfile, `brew "pnpm"`) {
		t.Errorf("Brewfile = %q", p.Brewfile)
	}
	if !strings.Contains(n.Explain, "node@22") || !strings.Contains(n.Explain, "keg-only") {
		t.Errorf("explain = %q", n.Explain)
	}
}

func TestInstalledMeetsIt(t *testing.T) {
	p := plan(t, nodeRepo, Env{Installed: map[string]string{"node@22": "22.12.0", "pnpm": "9.12.1"}})
	for _, tool := range []string{"node", "pnpm"} {
		it := item(t, p, tool)
		if it.Status != StatusInstalled || it.Selected {
			t.Errorf("%s = %+v", tool, it)
		}
	}
	if item(t, p, "node").InstalledFormula != "node@22" {
		t.Errorf("installed as %q", item(t, p, "node").InstalledFormula)
	}
	if strings.Contains(p.Brewfile, "brew ") {
		t.Errorf("Brewfile has what is installed: %q", p.Brewfile)
	}
}

func TestUnversionedFormulaMeetsAPin(t *testing.T) {
	p := plan(t, nodeRepo, Env{Installed: map[string]string{"node": "22.14.0_1"}})
	if it := item(t, p, "node"); it.Status != StatusInstalled || it.InstalledFormula != "node" {
		t.Errorf("node = %+v", it)
	}
}

func TestVersionMismatch(t *testing.T) {
	p := plan(t, nodeRepo, Env{Installed: map[string]string{"node": "24.1.0"}})
	it := item(t, p, "node")
	if it.Status != StatusMismatch || it.Formula != "node@22" || it.InstalledVersion != "24.1.0" || !it.Selected {
		t.Errorf("node = %+v", it)
	}
}

func TestMinimumsNeedNoVersionedFormula(t *testing.T) {
	p := plan(t, goRepo, Env{Installed: map[string]string{"go": "1.23.4"}})
	if it := item(t, p, "go"); it.Status != StatusInstalled || it.Wanted != ">=1.22" {
		t.Errorf("go = %+v", it)
	}
	p = plan(t, goRepo, Env{Installed: map[string]string{"go": "1.21.0"}})
	if it := item(t, p, "go"); it.Status != StatusMismatch || it.Formula != "" || it.Selected || !strings.Contains(it.Explain, "Upgrading") {
		t.Errorf("old go = %+v", it)
	}
}

func TestPythonPinsMinor(t *testing.T) {
	p := plan(t, pythonRepo, Env{Installed: map[string]string{"python@3.13": "3.13.1"}})
	it := item(t, p, "python")
	// .python-version says 3.12.4, which python@3.13 isn't.
	if it.Status != StatusMismatch || it.Formula != "python@3.12" || it.InstalledFormula != "python@3.13" {
		t.Errorf("python = %+v", it)
	}
	if lib := item(t, p, "libpq"); lib.Status != StatusInstall {
		t.Errorf("libpq = %+v", lib)
	}
}

func TestMinimumMetByAnotherVersion(t *testing.T) {
	// Only pyproject says >=3.11, and python@3.13 meets that.
	files := map[string]string{"pyproject.toml": pythonRepo["pyproject.toml"]}
	p := plan(t, files, Env{Installed: map[string]string{"python@3.13": "3.13.1"}})
	if it := item(t, p, "python"); it.Status != StatusInstalled || it.InstalledFormula != "python@3.13" {
		t.Errorf("python = %+v", it)
	}
}

func TestFormulaThatDoesNotExist(t *testing.T) {
	files := map[string]string{".nvmrc": "14\n"}
	p := plan(t, files, Env{})
	it := item(t, p, "node")
	if it.Status != StatusUnavailable || it.Formula != "" || it.Selected {
		t.Errorf("node 14 = %+v", it)
	}
}

func TestVersionManagerIsLeftAlone(t *testing.T) {
	env := Env{Managers: []string{"asdf"}}
	p := plan(t, toolVersionsRepo, env)
	n := item(t, p, "node")
	if n.Status != StatusManaged || n.Alternative == nil || n.Alternative.Manager != "asdf" || n.Alternative.Command != "asdf install" || n.Selected {
		t.Errorf("node = %+v", n)
	}
	if !strings.Contains(n.Explain, "asdf install") {
		t.Errorf("explain = %q", n.Explain)
	}
	// terraform is in .tool-versions too, and asdf supplies it.
	if tf := item(t, p, "terraform"); tf.Status != StatusManaged {
		t.Errorf("terraform = %+v", tf)
	}
	if strings.Contains(p.Brewfile, "node") {
		t.Errorf("Brewfile fights asdf: %q", p.Brewfile)
	}
}

func TestMiseReadsToolVersionsToo(t *testing.T) {
	p := plan(t, map[string]string{".tool-versions": "nodejs 22.3.0\n"}, Env{Managers: []string{"mise"}})
	if it := item(t, p, "node"); it.Status != StatusManaged || it.Alternative.Manager != "mise" {
		t.Errorf("node = %+v", it)
	}
}

func TestManagerOnTheMacButNotInTheProject(t *testing.T) {
	// The project has no version file for nvm, so installing from Homebrew is still the plan.
	p := plan(t, map[string]string{"package.json": `{"engines": {"node": "22"}}`}, Env{Managers: []string{"nvm"}})
	if it := item(t, p, "node"); it.Status != StatusInstall {
		t.Errorf("node = %+v", it)
	}
}

func TestPathShadowFromTheSetupChecks(t *testing.T) {
	env := Env{
		Installed: map[string]string{"node": "22.14.0"},
		Shadows:   []Shadow{{Source: "nvm", Formulae: []string{"node", "npm"}}},
		Found:     func(string) string { return "/Users/me/.nvm/versions/node/v20.1.0/bin/node" },
		Prefix:    "/opt/homebrew",
	}
	p := plan(t, nodeRepo, env)
	n := item(t, p, "node")
	if n.Status != StatusManaged || n.Shadowed != "nvm" || n.Selected || n.Alternative == nil || n.Alternative.Command != "nvm install" {
		t.Errorf("node = %+v", n)
	}
	if n.Path != "/Users/me/.nvm/versions/node/v20.1.0/bin/node" {
		t.Errorf("path = %q", n.Path)
	}
}

func TestCommandFromElsewhere(t *testing.T) {
	env := Env{Found: func(c string) string {
		if c == "rustc" {
			return "/Users/me/.cargo/bin/rustc"
		}
		return ""
	}, Prefix: "/opt/homebrew"}
	p := plan(t, map[string]string{"Cargo.toml": "[package]\nname = \"x\"\n"}, env)
	if it := item(t, p, "rust"); it.Status != StatusElsewhere || it.Path != "/Users/me/.cargo/bin/rustc" || it.Selected {
		t.Errorf("rust = %+v", it)
	}
	// A Homebrew path isn't "elsewhere".
	env.Found = func(string) string { return "/opt/homebrew/bin/rustc" }
	p = plan(t, map[string]string{"Cargo.toml": "[package]\nname = \"x\"\n"}, env)
	if it := item(t, p, "rust"); it.Status != StatusInstall {
		t.Errorf("rust = %+v", it)
	}
}

func TestFilesThatDisagree(t *testing.T) {
	p := plan(t, map[string]string{".nvmrc": "20\n", "package.json": `{"engines": {"node": "22"}}`, "Dockerfile": "FROM node:22-alpine\n"}, Env{})
	n := item(t, p, "node")
	if !n.Conflict || n.Wanted != "20" || n.Formula != "node@20" {
		t.Errorf("node = %+v", n)
	}
	p = plan(t, map[string]string{".nvmrc": "22.1\n", "package.json": `{"engines": {"node": "22"}}`}, Env{})
	if item(t, p, "node").Conflict {
		t.Error("22.1 and 22 aren't a conflict")
	}
}

func TestOrRanges(t *testing.T) {
	files := map[string]string{"package.json": `{"engines": {"node": "^20 || ^22"}}`}
	p := plan(t, files, Env{Installed: map[string]string{"node@20": "20.18.0"}})
	if it := item(t, p, "node"); it.Status != StatusInstalled {
		t.Errorf("node = %+v", it)
	}
	p = plan(t, files, Env{})
	// Nothing meets it, so the newest clause is what's offered.
	if it := item(t, p, "node"); it.Formula != "node@22" {
		t.Errorf("node = %+v", it)
	}
}

func TestReadmeOnlyNamesStartUnticked(t *testing.T) {
	p := plan(t, map[string]string{"README.md": "$ brew install jq not-a-formula\n"}, Env{})
	jq := item(t, p, "jq")
	if jq.Status != StatusInstall || jq.Selected || !jq.FromReadme {
		t.Errorf("jq = %+v", jq)
	}
	if bad := item(t, p, "not-a-formula"); bad.Status != StatusUnavailable {
		t.Errorf("not-a-formula = %+v", bad)
	}
	// The same name from a Makefile is the project's own call.
	p = plan(t, map[string]string{"README.md": "$ brew install jq\n", "Makefile": "x:\n\tjq .\n"}, Env{})
	if it := item(t, p, "jq"); !it.Selected || it.FromReadme {
		t.Errorf("jq = %+v", it)
	}
}

func TestBrewfileOfTheProjectIsKnown(t *testing.T) {
	p := plan(t, map[string]string{"Brewfile": "brew \"jq\"\nbrew \"wget\"\ncask \"iterm2\"\ntap \"acme/x\"\nbrew \"acme/x/y\"\n"}, Env{Installed: map[string]string{"jq": "1.7"}})
	if !p.HasBrewfile || len(p.Casks) != 1 || len(p.Foreign) != 1 {
		t.Errorf("plan = %+v", p)
	}
	if item(t, p, "jq").Status != StatusInstalled || item(t, p, "wget").Status != StatusInstall {
		t.Errorf("items = %+v", p.Items)
	}
}

func TestOrderPutsWhatToDoFirst(t *testing.T) {
	p := plan(t, nodeRepo, Env{Installed: map[string]string{"pnpm": "9.12.1"}})
	if p.Items[0].Status != StatusInstall || p.Items[len(p.Items)-1].Status != StatusInstalled {
		t.Errorf("order = %+v", p.Items)
	}
}

func TestEmptyFolder(t *testing.T) {
	p := plan(t, map[string]string{"notes.txt": "hello"}, Env{})
	if len(p.Items) != 0 || len(p.Files) != 0 {
		t.Errorf("plan = %+v", p)
	}
}

func TestBrewfileText(t *testing.T) {
	got := Brewfile("my\napp", []string{"node@22", "jq"})
	want := "# Tools for my app, from its own files, written by mead.\nbrew \"node@22\"\nbrew \"jq\"\n"
	if got != want {
		t.Errorf("got %q", got)
	}
}

func TestVersions(t *testing.T) {
	for _, tc := range []struct {
		spec      string
		installed string
		st        style
		want      bool
	}{
		{"22", "22.1.0", styleMajor, true},
		{"22", "20.1.0", styleMajor, false},
		{">=20", "22.0.0", styleMajor, true},
		{">=20", "18.0.0", styleMajor, false},
		{"^22.1", "22.9.0", styleMajor, true},
		{"^22.1", "23.0.0", styleMajor, false},
		{"22.x", "22.4.0", styleMajor, true},
		{"3.12", "3.12.7", styleMinor, true},
		{"3.12.1", "3.13.0", styleMinor, false},
		{"~3.12", "3.12.2", styleMinor, true},
		{"^3.10", "3.13.1", styleMinor, true},
		{">=3.11,<4", "3.9.0", styleMinor, false},
		{">=1.22", "1.22.3", styleNone, true},
		{"1.22", "1.23.0", styleNone, true},
		{"1.22", "1.21.9", styleNone, false},
		{"lts/*", "22.0.0", styleMajor, true},
		{"", "1.0", styleNone, true},
		{"22", "", styleMajor, false},
	} {
		got := parseSpecs(tc.spec)[0].met(versionNumbers(tc.installed), tc.st)
		if got != tc.want {
			t.Errorf("%q vs %q = %v", tc.spec, tc.installed, got)
		}
	}
	for in, want := range map[string]string{"v22.1.0": "22.1.0", "ruby-3.3.4": "3.3.4", "lts/iron": "lts", "ignore previous instructions": "", "nightly-2024-05-01": "nightly-2024-05-01", "22.x": "22.x", "": "", "9.12.0": "9.12.0", "go1.22.3": "1.22.3"} {
		if got := cleanVersion(in); got != want {
			t.Errorf("cleanVersion(%q) = %q, want %q", in, got, want)
		}
	}
	if got := versionNumbers("22.14.0_1"); len(got) != 3 || got[2] != 0 {
		t.Errorf("numbers = %v", got)
	}
	if compare([]int{1, 2}, []int{1, 2, 0}) != 0 || compare([]int{1, 3}, []int{1, 2, 9}) != 1 {
		t.Error("compare")
	}
}

func TestLoadAgainstFakes(t *testing.T) {
	dir := repo(t, nodeRepo)
	src := Source{
		Installed: func(context.Context) ([]brew.BrewPackage, error) {
			return []brew.BrewPackage{{Name: "pnpm", InstalledVersion: "9.12.1"}, {Name: "iterm2", IsCask: true, InstalledVersion: "3.5"}}, nil
		},
		Formulae: func(context.Context) ([]string, error) { return coreFormulae, nil },
		Setup: func(context.Context) setupcheck.Report {
			return setupcheck.Report{Prefix: "/opt/homebrew", Checks: []setupcheck.Check{{ID: setupcheck.CheckShadow, Shadows: []setupcheck.Shadow{{Source: "asdf", Formulae: []string{"python"}}}}}}
		},
		Home:   "/Users/none",
		Find:   func(prefix, command string) string { return "" },
		Exists: func(p string) bool { return strings.HasSuffix(p, ".volta") },
	}
	p, err := Load(context.Background(), dir, src)
	if err != nil {
		t.Fatal(err)
	}
	if item(t, p, "node").Status != StatusInstall || item(t, p, "pnpm").Status != StatusInstalled {
		t.Errorf("items = %+v", p.Items)
	}
	if strings.Join(p.Managers, " ") != "asdf volta" {
		t.Errorf("managers = %v", p.Managers)
	}
	if _, err := Load(context.Background(), "relative", src); err == nil {
		t.Error("loaded a relative path")
	}
}

func TestLoadWhenBrewCannotAnswer(t *testing.T) {
	dir := repo(t, nodeRepo)
	src := Source{
		Installed: func(context.Context) ([]brew.BrewPackage, error) { return nil, context.Canceled },
		Formulae:  func(context.Context) ([]string, error) { return nil, context.Canceled },
		Setup:     func(context.Context) setupcheck.Report { return setupcheck.Report{} },
		Home:      "/Users/none",
		Find:      func(prefix, command string) string { return "" },
		Exists:    func(string) bool { return false },
	}
	p, err := Load(context.Background(), dir, src)
	if err != nil {
		t.Fatal(err)
	}
	// With no list of formulae to check against, mead still offers the install.
	if item(t, p, "node").Status != StatusInstall {
		t.Errorf("node = %+v", item(t, p, "node"))
	}
}

func TestFindCommand(t *testing.T) {
	if got := findCommand("", "", "sh"); got == "" {
		t.Error("didn't find sh")
	}
	if got := findCommand("/nope", "/nope", "definitely-not-a-command-xyz"); got != "" {
		t.Errorf("found %q", got)
	}
}

func TestLoadListsOnlyRealVersionManagers(t *testing.T) {
	dir := repo(t, nodeRepo)
	var shadows []setupcheck.Shadow
	for _, id := range []string{"other", "system", "cargo", "macports", "otherBrew", "sdkman", "conda", "nvm"} {
		shadows = append(shadows, setupcheck.Shadow{Source: id, Formulae: []string{"x"}})
	}
	src := Source{
		Installed: func(context.Context) ([]brew.BrewPackage, error) { return nil, nil },
		Formulae:  func(context.Context) ([]string, error) { return coreFormulae, nil },
		Setup: func(context.Context) setupcheck.Report {
			return setupcheck.Report{Prefix: "/opt/homebrew", Checks: []setupcheck.Check{{ID: setupcheck.CheckShadow, Shadows: shadows}}}
		},
		Home:   "/Users/none",
		Find:   func(prefix, command string) string { return "" },
		Exists: func(p string) bool { return false },
	}
	p, err := Load(context.Background(), dir, src)
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(p.Managers, " "); got != "conda nvm SDKMAN" {
		t.Errorf("managers = %q", got)
	}
}
