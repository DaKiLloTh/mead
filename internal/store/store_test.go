package store

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// TestStoreEmptyPathIsUnpersistedNotBroken exercises the fallback path used
// by app.New when NewStore fails to initialize a real config directory: a
// Store constructed directly with an empty path (persistence disabled)
// should still accept mutations and reflect them in memory, rather than
// returning an error from every call because saveLocked unconditionally
// tries to write to an empty path.
func TestStoreEmptyPathIsUnpersistedNotBroken(t *testing.T) {
	s := &Store{data: newUserData()}

	if err := s.ToggleFavorite("cask:some-app"); err != nil {
		t.Fatalf("ToggleFavorite on in-memory store returned error: %v", err)
	}

	snap := s.Snapshot()
	if !snap.Favorites["cask:some-app"] {
		t.Fatalf("expected favorite to be set in memory, snapshot = %+v", snap.Favorites)
	}

	// A second mutation (unfavoriting) should likewise succeed and be
	// reflected.
	if err := s.ToggleFavorite("cask:some-app"); err != nil {
		t.Fatalf("ToggleFavorite (unset) on in-memory store returned error: %v", err)
	}
	if s.Snapshot().Favorites["cask:some-app"] {
		t.Fatalf("expected favorite to be cleared in memory")
	}

	// Other mutating methods should behave the same way.
	if err := s.SetNote("formula:foo", "hello"); err != nil {
		t.Fatalf("SetNote on in-memory store returned error: %v", err)
	}
	if got := s.Snapshot().Notes["formula:foo"]; got != "hello" {
		t.Fatalf("expected note to be set in memory, got %q", got)
	}
}

// TestStoreImportReplacesDataButKeepsSettings covers the main precedent
// Import is expected to follow (matching ClearAll): a valid import replaces
// favorites/tags/notes/snoozes/history wholesale, but an existing
// Settings.CaskAppDir survives untouched.
func TestStoreImportReplacesDataButKeepsSettings(t *testing.T) {
	s := &Store{data: newUserData()}

	// Seed some existing state, including a Settings value that a naive
	// import (one that didn't special-case Settings) would clobber.
	if err := s.ToggleFavorite("cask:old-app"); err != nil {
		t.Fatalf("seed ToggleFavorite: %v", err)
	}
	if err := s.SetCaskAppDir("/Users/me/Applications"); err != nil {
		t.Fatalf("seed SetCaskAppDir: %v", err)
	}

	imported := UserData{
		Favorites: map[string]bool{"cask:new-app": true},
		Tags:      map[string][]string{"formula:foo": {"dev"}},
		Notes:     map[string]string{"formula:foo": "a note"},
		Snoozed:   map[string]string{"cask:bar": "2099-01-01T00:00:00Z"},
		History:   []HistoryEntry{{Time: "2099-01-01T00:00:00Z", Action: "install", Name: "foo"}},
		// An imported Settings value should be ignored -- the current
		// CaskAppDir must survive, not this bogus one.
		Settings: Settings{CaskAppDir: "/should/not/be/used"},
	}

	if err := s.Import(imported); err != nil {
		t.Fatalf("Import returned error for well-formed data: %v", err)
	}

	snap := s.Snapshot()
	if snap.Favorites["cask:old-app"] {
		t.Fatalf("expected old favorite to be replaced, snapshot = %+v", snap.Favorites)
	}
	if !snap.Favorites["cask:new-app"] {
		t.Fatalf("expected imported favorite to be present, snapshot = %+v", snap.Favorites)
	}
	if got := snap.Tags["formula:foo"]; len(got) != 1 || got[0] != "dev" {
		t.Fatalf("expected imported tags, got %+v", got)
	}
	if got := snap.Notes["formula:foo"]; got != "a note" {
		t.Fatalf("expected imported note, got %q", got)
	}
	if got := snap.Snoozed["cask:bar"]; got != "2099-01-01T00:00:00Z" {
		t.Fatalf("expected imported snooze, got %q", got)
	}
	if len(snap.History) != 1 || snap.History[0].Name != "foo" {
		t.Fatalf("expected imported history, got %+v", snap.History)
	}
	if got := snap.Settings.CaskAppDir; got != "/Users/me/Applications" {
		t.Fatalf("expected existing Settings.CaskAppDir to survive import, got %q", got)
	}
}

// TestStoreImportRejectsGarbage covers the other half: data that doesn't
// look like a genuine UserData export (e.g. the zero value, which is what
// unrelated/garbage JSON unmarshals into) must be rejected, and rejecting
// it must not disturb whatever the store already had.
func TestStoreImportRejectsGarbage(t *testing.T) {
	s := &Store{data: newUserData()}

	if err := s.ToggleFavorite("cask:keep-me"); err != nil {
		t.Fatalf("seed ToggleFavorite: %v", err)
	}

	if err := s.Import(UserData{}); err == nil {
		t.Fatalf("expected Import to reject the zero-value UserData, got nil error")
	}

	snap := s.Snapshot()
	if !snap.Favorites["cask:keep-me"] {
		t.Fatalf("expected existing state to survive a rejected import, snapshot = %+v", snap.Favorites)
	}
}

func TestSnoozes(t *testing.T) {
	s := NewInMemory()
	if s.HasSnoozes() {
		t.Error("new store has snoozes")
	}
	_ = s.Snooze(PkgKey("old", false), time.Now().Add(-time.Minute))
	if s.HasSnoozes() || s.IsSnoozed("old", false) {
		t.Error("an expired snooze still counts")
	}
	_ = s.Snooze(PkgKey("git", false), time.Now().Add(time.Hour))
	if !s.HasSnoozes() || !s.IsSnoozed("git", false) {
		t.Error("git should be snoozed")
	}
	if s.IsSnoozed("git", true) {
		t.Error("snoozing a formula snoozed the cask of the same name")
	}
	_ = s.Unsnooze(PkgKey("git", false))
	if s.HasSnoozes() {
		t.Error("git is still snoozed")
	}
}

func TestDiscoverEnabledDefaultsOn(t *testing.T) {
	s := NewInMemory()
	if !s.DiscoverEnabled() {
		t.Fatal("Discover should be on by default")
	}
	if err := s.SetDiscoverEnabled(false); err != nil || s.DiscoverEnabled() {
		t.Fatal("should be off")
	}
	// Turning it off survives "clear my data", like other settings.
	if err := s.ClearAll(); err != nil || s.DiscoverEnabled() {
		t.Fatal("setting should survive ClearAll")
	}
}

func TestIntelNoticeDismissalIsRememberedAndSurvivesClearAll(t *testing.T) {
	s := NewInMemory()
	if s.IntelNoticeDismissed() {
		t.Fatal("dismissed by default")
	}
	if err := s.SetIntelNoticeDismissed(true); err != nil {
		t.Fatal(err)
	}
	if !s.IntelNoticeDismissed() {
		t.Fatal("not remembered")
	}
	if err := s.ClearAll(); err != nil {
		t.Fatal(err)
	}
	if !s.IntelNoticeDismissed() {
		t.Error("clearing mead's data should not bring the notice back")
	}
}

func TestBrewfilePathSetting(t *testing.T) {
	s := &Store{data: newUserData()}
	if s.BrewfilePath() != "" {
		t.Fatal("default should be blank")
	}
	if err := s.SetBrewfilePath("/x/Brewfile"); err != nil {
		t.Fatal(err)
	}
	if got := s.BrewfilePath(); got != "/x/Brewfile" {
		t.Errorf("got %q", got)
	}
}

func TestCoolOffSetting(t *testing.T) {
	s := &Store{data: newUserData()}
	if s.CoolOffDays() != 0 {
		t.Error("the wait is on by default")
	}
	if err := s.SetCoolOffDays(7); err != nil || s.CoolOffDays() != 7 {
		t.Errorf("set 7: %v, %d", err, s.CoolOffDays())
	}
	for _, bad := range []int{-1, MaxCoolOffDays + 1} {
		if err := s.SetCoolOffDays(bad); err == nil {
			t.Errorf("accepted %d", bad)
		}
	}
	if s.CoolOffDays() != 7 {
		t.Error("a refused wait changed the setting")
	}
}

func TestNoteVersions(t *testing.T) {
	s := &Store{data: newUserData()}
	t0 := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)
	note := func(at time.Time, v ...SeenVersion) {
		t.Helper()
		if err := s.NoteVersions(v, at); err != nil {
			t.Fatal(err)
		}
	}
	note(t0, SeenVersion{Key: "formula:a", Version: "1"}, SeenVersion{Key: "cask:b", Version: "5"})
	note(t0.AddDate(0, 0, 2), SeenVersion{Key: "formula:a", Version: "1"})
	if got, ok := s.FirstSeen("formula:a", "1"); !ok || !got.Equal(t0) {
		t.Errorf("seeing it again moved the clock: %v %v", got, ok)
	}
	if _, ok := s.FirstSeen("formula:a", "2"); ok {
		t.Error("another version was found")
	}
	if _, ok := s.FirstSeen("cask:b", "5"); !ok {
		t.Error("what wasn't on the second list was forgotten at once")
	}
	t2 := t0.AddDate(0, 0, 3)
	note(t2, SeenVersion{Key: "formula:a", Version: "2"})
	if got, ok := s.FirstSeen("formula:a", "2"); !ok || !got.Equal(t2) {
		t.Errorf("a new version didn't restart the clock: %v %v", got, ok)
	}
	note(t0.AddDate(0, 0, seenKeepDays+1), SeenVersion{Key: "formula:a", Version: "2"})
	if _, ok := s.FirstSeen("cask:b", "5"); ok {
		t.Error("a package that stayed off the list was never forgotten")
	}
}

func TestFirstSeenSurvivesClearAndImport(t *testing.T) {
	s := &Store{data: newUserData()}
	t0 := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)
	_ = s.NoteVersions([]SeenVersion{{Key: "formula:a", Version: "1"}}, t0)
	_ = s.SetCoolOffDays(3)
	if err := s.ClearAll(); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.FirstSeen("formula:a", "1"); !ok || s.CoolOffDays() != 3 {
		t.Error("clearing the data restarted the wait")
	}
	if err := s.Import(UserData{Favorites: map[string]bool{}, FirstSeen: map[string]SeenVersion{"formula:z": {Version: "9", At: t0.Format(time.RFC3339)}}}); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.FirstSeen("formula:a", "1"); !ok {
		t.Error("an import replaced what mead saw on this Mac")
	}
	if _, ok := s.FirstSeen("formula:z", "9"); ok {
		t.Error("an import brought in another Mac's record")
	}
	if got := s.Snapshot().FirstSeen; len(got) != 1 {
		t.Errorf("snapshot = %+v", got)
	}
}

func TestStoreWritesAtomicallyAndPrivately(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "store.json")
	// An older store.json was world-readable.
	if err := os.WriteFile(path, []byte("{}"), 0o644); err != nil {
		t.Fatal(err)
	}
	s := &Store{path: path, data: newUserData()}
	if err := s.SetNote("formula:foo", "private"); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(path); err != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("mode = %v, %v", info.Mode().Perm(), err)
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Errorf("temp files left behind: %v", entries)
	}
	raw, _ := os.ReadFile(path)
	if len(raw) == 0 || raw[0] != '{' {
		t.Errorf("content = %q", raw)
	}
	// A folder that can't be written to is an error, and the old file stays.
	if err := os.Chmod(dir, 0o500); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(dir, 0o700)
	if os.Getuid() != 0 {
		if err := s.SetNote("formula:bar", "x"); err == nil {
			t.Error("a failed write returned no error")
		}
		if after, _ := os.ReadFile(path); string(after) != string(raw) {
			t.Error("the old file changed")
		}
	}
}

// A package that stays outdated keeps its first-seen time past the 90 days.
func TestNoteVersionsKeepsWhatIsStillListed(t *testing.T) {
	s := &Store{data: newUserData()}
	t0 := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)
	v := []SeenVersion{{Key: "formula:foo", Version: "2.0"}}
	_ = s.NoteVersions(v, t0)
	_ = s.NoteVersions(v, t0.AddDate(0, 0, seenKeepDays+1))
	if got, ok := s.FirstSeen("formula:foo", "2.0"); !ok || !got.Equal(t0) {
		t.Errorf("first seen moved to %v (found %v)", got, ok)
	}
	_ = s.NoteVersions(v, t0.AddDate(0, 0, 2*seenKeepDays))
	if got, _ := s.FirstSeen("formula:foo", "2.0"); !got.Equal(t0) {
		t.Errorf("first seen moved later: %v", got)
	}
}

// A settings file from before the newer settings existed loads with the old
// behaviour: Discover on, no cool-off.
func TestOldSettingsFileLoadsWithDefaults(t *testing.T) {
	path := filepath.Join(t.TempDir(), "store.json")
	old := `{"favorites":{"formula:git":true},"tags":{},"notes":{},"snoozed":{},"history":[{"time":"2026-01-01T00:00:00Z","action":"install","name":"git","success":true}],"settings":{"caskAppDir":"~/Apps","includeAutoUpdatingCasks":true}}`
	if err := os.WriteFile(path, []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	s := &Store{path: path, data: newUserData()}
	s.load()
	if !s.DiscoverEnabled() {
		t.Error("Discover should stay on for an old file")
	}
	if s.CoolOffDays() != 0 {
		t.Errorf("cool-off = %d", s.CoolOffDays())
	}
	if s.BrewfilePath() != "" || s.IntelNoticeDismissed() {
		t.Error("new settings should be blank")
	}
	if s.CaskAppDir() != "~/Apps" {
		t.Error("old setting lost")
	}
	if snap := s.Snapshot(); !snap.Favorites["formula:git"] || len(snap.History) != 1 {
		t.Error("old data lost")
	}
	if _, ok := s.FirstSeen("formula:git", "1"); ok {
		t.Error("no first-seen data should exist")
	}
	if err := s.NoteVersions([]SeenVersion{{Key: "formula:git", Version: "1"}}, time.Now()); err != nil {
		t.Errorf("a nil first-seen map broke saving: %v", err)
	}
}

func TestAssistantSettingsDefaultOffAndPersist(t *testing.T) {
	s := NewInMemory()
	if on, agent := s.Assistant(); on || agent != "" {
		t.Errorf("default = %v, %q", on, agent)
	}
	if err := s.SetAssistant(true, "gemini"); err != nil {
		t.Fatal(err)
	}
	if on, agent := s.Assistant(); !on || agent != "gemini" {
		t.Errorf("saved = %v, %q", on, agent)
	}
}

func TestCustomAgentsSaveEditRemove(t *testing.T) {
	s := NewInMemory()
	if got := s.CustomAgents(); got == nil || len(got) != 0 {
		t.Fatalf("default = %#v", got)
	}
	a := CustomAgent{ID: "custom-one", Name: "One", Command: "/bin/one", Args: []string{"--acp"}, Env: map[string]string{"K": "v"}}
	if err := s.SaveCustomAgent(a); err != nil {
		t.Fatal(err)
	}
	if err := s.SaveCustomAgent(CustomAgent{ID: "custom-two", Name: "Two", Command: "two"}); err != nil {
		t.Fatal(err)
	}
	// Editing replaces in place and keeps the order.
	a.Name, a.Args = "Uno", nil
	if err := s.SaveCustomAgent(a); err != nil {
		t.Fatal(err)
	}
	got := s.CustomAgents()
	if len(got) != 2 || got[0].Name != "Uno" || len(got[0].Args) != 0 || got[0].Env["K"] != "v" || got[1].ID != "custom-two" {
		t.Fatalf("agents = %+v", got)
	}
	// What the caller gets is a copy.
	got[0].Env["K"] = "changed"
	if s.CustomAgents()[0].Env["K"] != "v" {
		t.Error("the stored agent shares its map with the caller")
	}
	if ok, err := s.RemoveCustomAgent("custom-one"); !ok || err != nil {
		t.Fatalf("remove = %v, %v", ok, err)
	}
	if ok, _ := s.RemoveCustomAgent("custom-one"); ok {
		t.Error("removed twice")
	}
	if got := s.CustomAgents(); len(got) != 1 || got[0].ID != "custom-two" {
		t.Errorf("agents = %+v", got)
	}
}

func TestUnreadableStoreIsMovedAsideAndReportedOnce(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "store.json")
	bad := `{"favorites":{"formula:wget":true},"notes":{"formula:wget":"keep me"},"history":[{"time":5}]}`
	if err := os.WriteFile(path, []byte(bad), 0o600); err != nil {
		t.Fatal(err)
	}
	s := &Store{path: path, data: newUserData()}
	s.load()
	moved := s.TakeDamaged()
	if !strings.HasPrefix(moved, path+".broken-") {
		t.Fatalf("moved to %q", moved)
	}
	if got, _ := os.ReadFile(moved); string(got) != bad {
		t.Errorf("the damaged file was changed: %s", got)
	}
	if s.TakeDamaged() != "" {
		t.Error("reported twice")
	}
	// The next save writes a fresh file and leaves the broken one alone.
	if err := s.ToggleFavorite("formula:x"); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(moved); string(got) != bad {
		t.Error("the broken copy was overwritten")
	}
	if _, err := os.Stat(path); err != nil {
		t.Errorf("no fresh store.json: %v", err)
	}
}

func TestReadableStoreIsNotMoved(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "store.json")
	os.WriteFile(path, []byte(`{"favorites":{"formula:a":true}}`), 0o600)
	s := &Store{path: path, data: newUserData()}
	s.load()
	if s.TakeDamaged() != "" {
		t.Error("a good file was moved")
	}
	if entries, _ := os.ReadDir(dir); len(entries) != 1 {
		t.Errorf("%d files", len(entries))
	}
}

func TestVulnWatchSettings(t *testing.T) {
	s := NewInMemory()
	if on, hours, last := s.VulnWatch(); on || hours != DefaultVulnWatchHours || !last.IsZero() {
		t.Errorf("defaults: %v %d %v", on, hours, last)
	}
	if err := s.SetVulnWatch(true, 5); err == nil {
		t.Error("accepted 5 hours")
	}
	if err := s.SetVulnWatch(true, 168); err != nil {
		t.Fatal(err)
	}
	at := time.Date(2026, 12, 27, 9, 0, 0, 0, time.UTC)
	_ = s.NoteVulnChecked(at)
	if on, hours, last := s.VulnWatch(); !on || hours != 168 || !last.Equal(at) {
		t.Errorf("got %v %d %v", on, hours, last)
	}
	// Changing the interval keeps the last check. Turning it on again resets it.
	_ = s.SetVulnWatch(true, 6)
	if _, _, last := s.VulnWatch(); last.IsZero() {
		t.Error("changing how often forgot the last check")
	}
	_ = s.SetVulnWatch(false, 6)
	_ = s.SetVulnWatch(true, 6)
	if _, _, last := s.VulnWatch(); !last.IsZero() {
		t.Error("turning on again kept the last check")
	}
}

func TestNoteAdvisories(t *testing.T) {
	s := NewInMemory()
	now := time.Date(2026, 12, 27, 9, 0, 0, 0, time.UTC)
	fresh, _ := s.NoteAdvisories([]string{"a|1"}, now)
	if len(fresh) != 0 {
		t.Errorf("baseline returned %v", fresh)
	}
	fresh, _ = s.NoteAdvisories([]string{"a|1", "a|2"}, now)
	if len(fresh) != 1 || fresh[0] != "a|2" {
		t.Errorf("fresh = %v", fresh)
	}
	// Gone, then back: told about again.
	s.NoteAdvisories(nil, now)
	fresh, _ = s.NoteAdvisories([]string{"a|2"}, now)
	if len(fresh) != 1 {
		t.Errorf("returned advisory: %v", fresh)
	}
	// Clearing data and importing keep what was seen.
	if err := s.ClearAll(); err != nil {
		t.Fatal(err)
	}
	if got := s.Snapshot().SeenAdvisories; len(got) != 1 {
		t.Errorf("ClearAll kept %v", got)
	}
	if err := s.Import(s.Snapshot()); err != nil {
		t.Fatal(err)
	}
	if got := s.Snapshot().SeenAdvisories; len(got) != 1 {
		t.Errorf("Import kept %v", got)
	}
}

func TestSetupChecklistSeenIsRememberedAndSurvivesClearAll(t *testing.T) {
	s := NewInMemory()
	if s.SetupChecklistSeen() {
		t.Fatal("seen by default")
	}
	if err := s.SetSetupChecklistSeen(true); err != nil {
		t.Fatal(err)
	}
	if !s.SetupChecklistSeen() {
		t.Fatal("not remembered")
	}
	if err := s.ClearAll(); err != nil {
		t.Fatal(err)
	}
	if !s.SetupChecklistSeen() {
		t.Error("clearing mead's data should not bring the checklist back")
	}
}

func TestSkippedCasks(t *testing.T) {
	s := NewInMemory()
	if got := s.SkippedCasks(); len(got) != 0 {
		t.Fatalf("starts with %v", got)
	}
	_ = s.SetCaskSkipped("zoom", true)
	_ = s.SetCaskSkipped("firefox", true)
	_ = s.SetCaskSkipped("zoom", true) // twice is once
	if got := s.SkippedCasks(); !slices.Equal(got, []string{"firefox", "zoom"}) {
		t.Errorf("got %v", got)
	}
	_ = s.SetCaskSkipped("firefox", false)
	if got := s.SkippedCasks(); !slices.Equal(got, []string{"zoom"}) {
		t.Errorf("got %v", got)
	}
	// The list is a copy.
	s.SkippedCasks()[0] = "x"
	if got := s.SkippedCasks(); got[0] != "zoom" {
		t.Errorf("changed from outside: %v", got)
	}
}

func TestSnapshotSettingsDefaultOnAndSurviveARestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "mead", "store.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	s := &Store{path: path, data: newUserData()}
	if auto, keep := s.Snapshots(); !auto || keep != 0 {
		t.Errorf("defaults = %v, %d", auto, keep)
	}
	if err := s.SetSnapshots(false, 12); err != nil {
		t.Fatal(err)
	}
	if err := s.SetSnapshots(false, -4); err != nil {
		t.Fatal(err)
	}
	if _, keep := s.Snapshots(); keep != 0 {
		t.Errorf("negative keep = %d", keep)
	}
	if err := s.SetSnapshots(false, 12); err != nil {
		t.Fatal(err)
	}
	again := &Store{path: path, data: newUserData()}
	again.load()
	if auto, keep := again.Snapshots(); auto || keep != 12 {
		t.Errorf("after restart = %v, %d", auto, keep)
	}
	if again.Dir() != filepath.Dir(path) {
		t.Errorf("dir = %q", again.Dir())
	}
	if NewInMemory().Dir() != "" {
		t.Error("an in-memory store has a folder")
	}
}

func TestStoreInstallOptions(t *testing.T) {
	s := &Store{data: newUserData()}
	key := InstallOptionsKey("install", "wget", false)
	if key != "install:formula:wget" {
		t.Fatalf("key = %q", key)
	}
	if got := s.InstallOptions(key); len(got) != 0 {
		t.Fatalf("nothing saved yet, got %v", got)
	}
	if err := s.SetInstallOptions(key, []string{"build-from-source", "verbose"}); err != nil {
		t.Fatal(err)
	}
	got := s.InstallOptions(key)
	if !slices.Equal(got, []string{"build-from-source", "verbose"}) {
		t.Fatalf("got %v", got)
	}
	// What's returned is a copy.
	got[0] = "changed"
	if s.InstallOptions(key)[0] != "build-from-source" {
		t.Fatal("the stored options were changed through the returned slice")
	}
	// Reinstall and install are kept apart, so are formula and cask.
	if len(s.InstallOptions(InstallOptionsKey("reinstall", "wget", false))) != 0 || len(s.InstallOptions(InstallOptionsKey("install", "wget", true))) != 0 {
		t.Fatal("options leaked to another command or kind")
	}
	// An export leaves them out, an import keeps them, and none forgets them.
	if len(s.Snapshot().InstallOptions) != 0 {
		t.Fatal("the export carries install options")
	}
	if err := s.Import(*newUserData()); err != nil {
		t.Fatal(err)
	}
	if len(s.InstallOptions(key)) != 2 {
		t.Fatal("an import dropped this Mac's install options")
	}
	if err := s.SetInstallOptions(key, nil); err != nil {
		t.Fatal(err)
	}
	if len(s.InstallOptions(key)) != 0 || len(s.data.InstallOptions) != 0 {
		t.Fatal("none didn't forget them")
	}
	if err := s.SetInstallOptions(key, nil); err != nil {
		t.Fatal(err)
	}
}

func TestStoreInstallOptionsSurviveARestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "data.json")
	s := &Store{path: path, data: newUserData()}
	if err := s.SetInstallOptions("install:formula:jq", []string{"head"}); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(path)
	if err != nil || !strings.Contains(string(raw), `"installOptions"`) {
		t.Fatalf("not written: %v %s", err, raw)
	}
}

func TestHouseRulesDefaultOnAndEmptyThenPersist(t *testing.T) {
	s := NewInMemory()
	if rules, on := s.HouseRules(); len(rules) != 0 || !on {
		t.Errorf("default = %v, %v", rules, on)
	}
	if err := s.SetHouseRules([]string{"  Use pyenv\n", "Prefer casks"}, false); err != nil {
		t.Fatal(err)
	}
	if rules, on := s.HouseRules(); len(rules) != 2 || rules[0] != "Use pyenv" || on {
		t.Errorf("saved = %v, %v", rules, on)
	}
}

func TestHouseRulesLimitsLeaveTheListAlone(t *testing.T) {
	s := NewInMemory()
	if err := s.SetHouseRules([]string{"keep me"}, true); err != nil {
		t.Fatal(err)
	}
	long := strings.Repeat("a", 201)
	if err := s.SetHouseRules([]string{"x", long}, true); err == nil {
		t.Error("a rule over 200 characters was saved")
	}
	many := make([]string, 21)
	for i := range many {
		many[i] = fmt.Sprint("rule ", i)
	}
	if err := s.SetHouseRules(many, true); err == nil {
		t.Error("21 rules were saved")
	}
	if rules, _ := s.HouseRules(); len(rules) != 1 || rules[0] != "keep me" {
		t.Errorf("a refused save changed the list: %v", rules)
	}
}

func TestHouseRulesReadFromAHandEditedFileAreTidied(t *testing.T) {
	s := NewInMemory()
	s.data.Settings.HouseRules = []string{"fine", "", strings.Repeat("b", 900), "bad\x00char"}
	rules, _ := s.HouseRules()
	if len(rules) != 2 || rules[0] != "fine" || rules[1] != "badchar" {
		t.Errorf("got %v", rules)
	}
}
