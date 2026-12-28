package app

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"mead/internal/brew"
	"mead/internal/move"
	"mead/internal/store"
)

const moveBrewfile = "tap \"hashicorp/tap\"\nbrew \"wget\"\nbrew \"jq\"\ncask \"firefox\"\ncask \"intel-thing\"\nmas \"Things 3\", id: 904280696\n"

func moveBundle() move.Bundle {
	return move.Bundle{
		Manifest: move.NewManifest("3.0.0", "x86_64", true),
		Brewfile: moveBrewfile,
		Data: move.Data{
			Favorites: []string{"formula:jq"},
			Tags:      map[string][]string{"formula:jq": {"cli"}},
			Notes:     map[string]string{"formula:jq": "parse json"},
			Held:      map[string]string{"cask:firefox": time.Now().Add(24 * time.Hour).Format(time.RFC3339)},
			Pins:      []move.PinRef{{Name: "jq"}, {Name: "firefox", Cask: true}, {Name: "wget"}},
			Services:  []string{"jq", "postgresql@17"},
			Settings:  move.Settings{CoolOffDays: 5},
		},
	}
}

func saveBundleTo(t *testing.T, b move.Bundle) string {
	t.Helper()
	file := filepath.Join(t.TempDir(), "mead-move.zip")
	real := askSavePath
	t.Cleanup(func() { askSavePath = real })
	askSavePath = func(string, string) (string, error) { return file, nil }
	got, err := saveMoveBundle(b)
	if err != nil || got != file {
		t.Fatalf("save = %q, %v", got, err)
	}
	return file
}

func TestPlanMoveFromBundle(t *testing.T) {
	b := moveBundle()
	var asked [2][]string
	plan, err := planMove(&b, moveInputs{
		pkgs: []brew.BrewPackage{{Name: "wget", FullName: "wget", Installed: true}, {Name: "jq", Installed: false}},
		taps: []string{"Homebrew/bundle"},
		arch: "arm64",
		mine: store.UserData{Favorites: map[string]bool{}, Tags: map[string][]string{}, Notes: map[string]string{}, Snoozed: map[string]string{}},
		avail: func(f, c []string) (map[string]brew.PackageAvailability, error) {
			asked = [2][]string{f, c}
			return map[string]brew.PackageAvailability{
				"formula:jq":       {},
				"cask:firefox":     {},
				"cask:intel-thing": {NeedsArch: "x86_64"},
			}, nil
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	// Only what isn't installed is asked about.
	if strings.Join(asked[0], ",") != "jq" || strings.Join(asked[1], ",") != "firefox,intel-thing" {
		t.Errorf("asked = %v", asked)
	}
	if len(plan.Present) != 1 || plan.Present[0].Name != "wget" || len(plan.Install) != 2 {
		t.Errorf("plan = %+v", plan)
	}
	if len(plan.Skipped) != 1 || plan.Skipped[0].Reason != move.SkipIntelOnly || !plan.DifferentCPU {
		t.Errorf("skipped = %+v", plan.Skipped)
	}
	if len(plan.TapsToAdd) != 1 || plan.TapsToAdd[0] != "hashicorp/tap" || len(plan.Other) != 1 {
		t.Errorf("taps = %v other = %v", plan.TapsToAdd, plan.Other)
	}
	// wget stays pinned from the bundle, jq and firefox are about to be installed.
	if len(plan.Pins) != 3 || len(plan.Services) != 1 {
		t.Errorf("pins = %v services = %v", plan.Pins, plan.Services)
	}
}

func TestPlanMoveNothingToAskAbout(t *testing.T) {
	b := moveBundle()
	b.Brewfile = "brew \"wget\"\n"
	plan, err := planMove(&b, moveInputs{
		pkgs: []brew.BrewPackage{{Name: "wget", Installed: true}},
		avail: func(_, _ []string) (map[string]brew.PackageAvailability, error) {
			t.Error("asked brew about nothing")
			return nil, nil
		},
	})
	if err != nil || len(plan.Install) != 0 {
		t.Errorf("plan = %+v, %v", plan, err)
	}
}

func TestPlanMoveSkipsTapPackagesAndPassesCorePrefixes(t *testing.T) {
	b := moveBundle()
	b.Brewfile = "brew \"hashicorp/tap/terraform\"\nbrew \"homebrew/core/ripgrep\"\n"
	var asked []string
	_, err := planMove(&b, moveInputs{avail: func(f, _ []string) (map[string]brew.PackageAvailability, error) {
		asked = f
		return nil, nil
	}})
	if err != nil || strings.Join(asked, ",") != "ripgrep" {
		t.Errorf("asked = %v, %v", asked, err)
	}
}

func TestSaveAndMergeBetweenTwoMacs(t *testing.T) {
	file := saveBundleTo(t, moveBundle())
	// The second Mac has its own note and a favorite.
	second := &App{store: store.NewInMemory()}
	_ = second.store.SetNote("formula:jq", "my own")
	_ = second.store.ToggleFavorite("formula:wget")
	_ = second.store.SetCaskAppDir("/Apps")

	s, err := second.MoveBundleSummary(file)
	if err != nil || len(s.Formulae) != 2 || s.Notes != 1 || s.Pins != 3 {
		t.Fatalf("summary = %+v, %v", s, err)
	}
	if err := second.MergeMoveData(file); err != nil {
		t.Fatal(err)
	}
	u := second.store.Snapshot()
	if !u.Favorites["formula:jq"] || !u.Favorites["formula:wget"] || u.Notes["formula:jq"] != "my own" ||
		u.Tags["formula:jq"][0] != "cli" || u.Snoozed["cask:firefox"] == "" || u.Settings.CoolOffDays != 5 || u.Settings.CaskAppDir != "/Apps" {
		t.Errorf("merged = %+v", u)
	}
}

func TestMergeMoveDataNeedsData(t *testing.T) {
	b := moveBundle()
	b.Manifest.HasData = false
	file := saveBundleTo(t, b)
	a := &App{store: store.NewInMemory()}
	if err := a.MergeMoveData(file); err == nil || !strings.Contains(err.Error(), "no mead data") {
		t.Errorf("err = %v", err)
	}
}

func TestMoveRefusesDamagedFiles(t *testing.T) {
	dir := t.TempDir()
	bad := filepath.Join(dir, "bad.zip")
	_ = os.WriteFile(bad, []byte("not a zip"), 0o644)
	a, ev, marker := dryRunApp(t)
	if _, err := a.MoveBundleSummary(bad); err == nil {
		t.Error("summary of a damaged file")
	}
	if err := a.MergeMoveData(bad); err == nil {
		t.Error("merge of a damaged file")
	}
	if _, err := a.FinishMoveBundle(bad, true, true); err == nil {
		t.Error("finish of a damaged file")
	}
	a.ImportMoveBundle(bad, false)
	ev.wait(t, 1)
	if !strings.Contains(ev.done[0].Error, "isn't a zip") || ev.done[0].Success {
		t.Errorf("import of a damaged file: %+v", ev.done)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Error("something ran")
	}
}

func TestFinishMovePinsAndStartsOnlyWhatIsInstalled(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	a, ev, marker := dryRunApp(t)
	b := moveBundle()
	have := []brew.BrewPackage{
		{Name: "jq", Installed: true}, {Name: "firefox", IsCask: true, Installed: true}, {Name: "wget", Installed: false},
	}
	ids := a.finishMove(b.Data, have, true, true)
	if len(ids) != 3 {
		t.Fatalf("jobs = %v", ids)
	}
	ev.wait(t, 3)
	out := ev.joined()
	for _, want := range []string{"would run brew pin jq", "would run brew pin --cask firefox", "would run brew services start jq"} {
		if !strings.Contains(out, want) {
			t.Errorf("output lacks %q:\n%s", want, out)
		}
	}
	for _, not := range []string{"wget", "postgresql"} {
		if strings.Contains(out, not) {
			t.Errorf("output has %q:\n%s", not, out)
		}
	}
	if _, err := os.Stat(marker); err == nil {
		t.Error("something really ran in a dry run")
	}
	if got := a.finishMove(b.Data, have, false, false); len(got) != 0 {
		t.Errorf("nothing was asked for but %v started", got)
	}
}

func TestFinishMoveRefusesBadNames(t *testing.T) {
	a, _, _ := dryRunApp(t)
	d := move.Data{Pins: []move.PinRef{{Name: "a b"}}, Services: []string{"x;y"}}
	have := []brew.BrewPackage{{Name: "a b", Installed: true}, {Name: "x;y", Installed: true}}
	if ids := a.finishMove(d, have, true, true); len(ids) != 0 {
		t.Errorf("jobs = %v", ids)
	}
}

func TestWriteMoveBrewfile(t *testing.T) {
	t.Setenv("TMPDIR", t.TempDir())
	// A folder from an earlier day is removed, today's stays.
	old := filepath.Join(os.TempDir(), moveDirPrefix+"old")
	fresh := filepath.Join(os.TempDir(), moveDirPrefix+"fresh")
	_ = os.Mkdir(old, 0o700)
	_ = os.Mkdir(fresh, 0o700)
	_ = os.Chtimes(old, time.Now().Add(-48*time.Hour), time.Now().Add(-48*time.Hour))
	file, err := writeMoveBrewfile("brew \"wget\"\n")
	if err != nil {
		t.Fatal(err)
	}
	st, _ := os.Stat(file)
	if st.Mode().Perm() != 0o600 || read(t, file) != "brew \"wget\"\n" {
		t.Errorf("file = %v", st.Mode())
	}
	if _, err := os.Stat(old); err == nil {
		t.Error("the old folder is still there")
	}
	if _, err := os.Stat(fresh); err != nil {
		t.Error("today's folder was removed")
	}
}

func TestPinsAndServicesRead(t *testing.T) {
	pins := pinsOf([]brew.BrewPackage{
		{Name: "a", Installed: true, Pinned: true}, {Name: "b", Installed: true}, {Name: "c", IsCask: true, Installed: true, Pinned: true}, {Name: "d", Pinned: true},
	})
	if len(pins) != 2 || pins[1].Name != "c" || !pins[1].Cask {
		t.Errorf("pins = %+v", pins)
	}
	got := runningServices([]brew.Service{{Name: "x", Running: true}, {Name: "y", Status: "started"}, {Name: "z", Status: "none"}})
	if strings.Join(got, ",") != "x,y" {
		t.Errorf("services = %v", got)
	}
}

// The export is the user's own file, so a dry run still writes it. The unsafe
// Brewfile never reaches the dialog.
func TestSaveMoveBundleInDryRunAndUnsafe(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	file := saveBundleTo(t, moveBundle())
	if _, err := os.Stat(file); err != nil {
		t.Errorf("not written: %v", err)
	}
	asked := false
	real := askSavePath
	t.Cleanup(func() { askSavePath = real })
	askSavePath = func(string, string) (string, error) { asked = true; return "", nil }
	b := moveBundle()
	b.Brewfile = "system \"id\"\n"
	if _, err := saveMoveBundle(b); err == nil || asked {
		t.Errorf("err = %v asked = %v", err, asked)
	}
	// Cancelling the dialog is not an error. A name without .zip gets it.
	if p, err := saveMoveBundle(moveBundle()); p != "" || err != nil {
		t.Errorf("cancel = %q, %v", p, err)
	}
	dir := t.TempDir()
	askSavePath = func(string, string) (string, error) { return filepath.Join(dir, "bundle"), nil }
	if p, err := saveMoveBundle(moveBundle()); err != nil || !strings.HasSuffix(p, "bundle.zip") {
		t.Errorf("name = %q, %v", p, err)
	}
}

// Export from this Mac's Homebrew and open it again: with nothing changed in
// between, every package is already here. Reads only.
func TestMoveRoundTripWithRealHomebrew(t *testing.T) {
	if _, err := brew.ResolveBrewPath(); err != nil {
		t.Skip("Homebrew isn't installed")
	}
	t.Setenv("HOMEBREW_NO_AUTO_UPDATE", "1")
	t.Setenv("GITHUB_ACTIONS", "")
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	a := &App{ctx: ctx, store: store.NewInMemory()}
	_ = a.store.SetNote("formula:wget", "a note")
	file := filepath.Join(t.TempDir(), "mead-move.zip")
	real := askSavePath
	t.Cleanup(func() { askSavePath = real })
	askSavePath = func(string, string) (string, error) { return file, nil }

	sum, err := a.MoveExportSummary()
	if err != nil || sum.Notes != 1 {
		t.Fatalf("summary = %+v, %v", sum, err)
	}
	if path, err := a.ExportMoveBundle(nil, true); err != nil || path != file {
		t.Fatalf("export = %q, %v", path, err)
	}
	plan, err := a.PreviewMoveBundle(file)
	if err != nil {
		t.Fatal(err)
	}
	if len(plan.Install) != 0 || len(plan.Skipped) != 0 || plan.DifferentCPU || !plan.HasData || plan.Merge.Notes != 0 {
		t.Errorf("plan = %+v", plan)
	}
	if _, err := a.ExportMoveBundle([]string{"nonsense"}, true); err == nil {
		t.Error("an unknown entry type was accepted")
	}
}

func TestStartMoveInstallRunsTheCheckedBrewfile(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "1")
	t.Setenv("TMPDIR", t.TempDir())
	a, ev, marker := dryRunApp(t)
	b := moveBundle()
	plan := move.NewPlan(&b, move.Env{
		Arch: "arm64", Installed: map[string]bool{}, Tapped: map[string]bool{},
		Avail: map[string]move.Avail{"cask:intel-thing": {NeedsArch: "x86_64"}},
	})
	a.startMoveInstall(plan, false)
	ev.wait(t, 1)
	out := ev.joined()
	if !strings.Contains(out, "dry run: would run brew bundle install --file=") || !strings.HasSuffix(strings.TrimSpace(out), "--no-upgrade") {
		t.Fatalf("output = %q", out)
	}
	file := strings.Fields(strings.SplitN(out, "--file=", 2)[1])[0]
	got := read(t, file)
	if strings.Contains(got, "intel-thing") || !strings.Contains(got, `cask "firefox"`) {
		t.Errorf("Brewfile = %q", got)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Error("something really ran")
	}
	// With upgrade asked for, brew isn't told to leave installed packages alone.
	a.startMoveInstall(plan, true)
	ev.wait(t, 2)
	if strings.Count(ev.joined(), "--no-upgrade") != 1 {
		t.Errorf("output = %q", ev.joined())
	}
}

func TestStartMoveInstallRefusesAnEmptyPlan(t *testing.T) {
	a, ev, marker := dryRunApp(t)
	a.startMoveInstall(move.Plan{}, false)
	ev.wait(t, 1)
	if ev.done[0].Success || !strings.Contains(ev.done[0].Error, "nothing to install") {
		t.Errorf("done = %+v", ev.done)
	}
	if _, err := os.Stat(marker); err == nil {
		t.Error("something ran")
	}
}

// A move is carried out by the user, so it keeps every package manager's
// entries. Only mead's own automatic reads leave them out.
func TestMoveExportKeepsOtherManagersButAutomaticReadsDoNot(t *testing.T) {
	export, _ := brew.BundleDumpArgs(nil)
	for _, a := range export {
		if strings.HasPrefix(a, "--no-") {
			t.Errorf("the export leaves something out: %v", export)
		}
	}
	if auto := brew.BundleReadArgs(); !slices.Contains(auto, "--no-cargo") || !slices.Contains(auto, "--no-npm") {
		t.Errorf("an automatic read asks other managers: %v", auto)
	}
}
