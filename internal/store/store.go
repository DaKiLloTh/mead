// Package store handles mead's own small, locally persisted blob of user
// preferences -- favorites, tags, notes, snoozes, history, and app-level
// settings -- that Homebrew itself has no concept of. It's self-contained
// and has no dependency on the brew data layer.
package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"mead/internal/houserules"
)

// HistoryEntry records one completed brew action for the activity log.
type HistoryEntry struct {
	Time    string `json:"time"`
	Action  string `json:"action"`
	Name    string `json:"name"`
	IsCask  bool   `json:"isCask"`
	Success bool   `json:"success"`
	// Via names the AI assistant that asked for it, if one did.
	Via string `json:"via,omitempty"`
	// From and To are the versions before and after an upgrade of one
	// formula, when mead could read them. They let History offer to undo it.
	From string `json:"from,omitempty"`
	To   string `json:"to,omitempty"`
	// Note says why a job didn't run: "quit" when mead quit while it was still
	// waiting in the queue.
	Note string `json:"note,omitempty"`
}

// Settings holds mead's own app-level preferences (as opposed to Homebrew's,
// which live in Homebrew's own config -- see the App's Analytics methods).
type Settings struct {
	CaskAppDir string `json:"caskAppDir"` // blank = brew's default (/Applications)
	// Which casks Updates includes that brew leaves out: ones that update
	// themselves, and ones whose version is :latest.
	IncludeAutoUpdatingCasks bool `json:"includeAutoUpdatingCasks"`
	IncludeLatestCasks       bool `json:"includeLatestCasks"`
	// IntelNoticeDismissed is set once the user closes the notice that
	// Homebrew is ending support for Intel Macs.
	IntelNoticeDismissed bool `json:"intelNoticeDismissed"`
	// SetupChecklistSeen is set once the user has closed the first-run
	// checklist of setup checks (see internal/setupcheck).
	SetupChecklistSeen bool `json:"setupChecklistSeen,omitempty"`
	// BrewfilePath is the Brewfile mead keeps up to date. Blank means brew's
	// default one.
	BrewfilePath string `json:"brewfilePath,omitempty"`
	// CoolOffDays is how long to hold a new version before suggesting it. 0 is off.
	CoolOffDays int `json:"coolOffDays"`
	// DiscoverOff stops mead downloading install analytics from
	// formulae.brew.sh for Discover and popularity sorting. It is a "off"
	// flag so that existing settings files keep Discover on.
	DiscoverOff bool `json:"discoverOff"`
	// AssistantOn turns on the chat with an AI assistant (see
	// internal/assistant). It is off until the user says so.
	AssistantOn bool `json:"assistantOn,omitempty"`
	// AssistantAgent is the ID of the assistant they chose.
	AssistantAgent string `json:"assistantAgent,omitempty"`
	// HouseRules are the user's preferences for Meadow, added to the start of
	// each new conversation (see internal/houserules). They only restrict.
	HouseRules []string `json:"houseRules,omitempty"`
	// HouseRulesOff keeps the rules but stops sending them. It is an "off"
	// flag so rules are used as soon as they are added.
	HouseRulesOff bool `json:"houseRulesOff,omitempty"`
	// CustomAgents are assistants the user added themselves, next to the ones
	// mead finds.
	CustomAgents []CustomAgent `json:"customAgents,omitempty"`
	// VulnWatchOn turns on the background check for new vulnerabilities in
	// what is installed. It is off until the user says so.
	VulnWatchOn bool `json:"vulnWatchOn,omitempty"`
	// VulnWatchHours is how often to check. 0 means the default, daily.
	VulnWatchHours int `json:"vulnWatchHours,omitempty"`
	// VulnWatchLast is when the last check finished, RFC3339.
	VulnWatchLast string `json:"vulnWatchLast,omitempty"`
	// VulnWatchBaselined is set once the first check after turning it on has
	// noted the advisories that were already there, so only newer ones notify.
	VulnWatchBaselined bool `json:"vulnWatchBaselined,omitempty"`
	// PreviewLookupsOff stops mead asking Homebrew's registry and cask
	// download servers how big a package is before it's installed. It is an
	// "off" flag so that existing settings files keep the lookups on.
	PreviewLookupsOff bool `json:"previewLookupsOff,omitempty"`
	// SkippedCasks are casks whose missing app the person chose to ignore,
	// such as one on a drive that isn't plugged in.
	SkippedCasks []string `json:"skippedCasks,omitempty"`
	// SnapshotsOff stops mead saving a Brewfile snapshot before it changes
	// packages. It is an "off" flag so that existing settings files keep them on.
	SnapshotsOff bool `json:"snapshotsOff,omitempty"`
	// SnapshotsKeep is how many snapshots to keep. 0 means the default.
	SnapshotsKeep int `json:"snapshotsKeep,omitempty"`
}

// CustomAgent is an assistant program the user added in Settings: a program
// that speaks the Agent Client Protocol, with what it needs to start.
type CustomAgent struct {
	// ID is "custom-" and a short name, chosen when it is first saved.
	ID   string `json:"id"`
	Name string `json:"name"`
	// Command is the program: a full path, or a name found on the PATH mead
	// gives agents.
	Command string   `json:"command"`
	Args    []string `json:"args"`
	// Env is added to the environment the program starts with.
	Env map[string]string `json:"env"`
}

// SeenVersion is the latest version of an outdated package and when mead
// first saw it.
type SeenVersion struct {
	Key     string `json:"key,omitempty"`
	Version string `json:"version"`
	At      string `json:"at,omitempty"` // RFC3339
}

// UserData is the small, locally persisted blob of user preferences that
// Homebrew itself has no concept of (favorites, tags, notes, snoozes, and
// a log of what mead has done).
type UserData struct {
	Favorites map[string]bool     `json:"favorites"`
	Tags      map[string][]string `json:"tags"`
	Notes     map[string]string   `json:"notes"`
	Snoozed   map[string]string   `json:"snoozed"` // key -> RFC3339 "snoozed until"
	History   []HistoryEntry      `json:"history"`
	Settings  Settings            `json:"settings"`
	// FirstSeen is when mead first saw the latest version of each outdated
	// package, for the update cool-off. Keyed like Snoozed.
	FirstSeen map[string]SeenVersion `json:"firstSeen"`
	// SeenAdvisories are the open advisories mead has already told the user
	// about or noted as already there, as "<package>|<advisory ID>" -> when.
	SeenAdvisories map[string]string `json:"seenAdvisories,omitempty"`
	// InstallOptions are the brew options last used to install or reinstall a
	// package, as "install:formula:wget" -> ["build-from-source"]. Like
	// FirstSeen they describe this Mac: exports leave them out and imports keep them.
	InstallOptions map[string][]string `json:"installOptions,omitempty"`
}

func newUserData() *UserData {
	return &UserData{
		Favorites: map[string]bool{},
		Tags:      map[string][]string{},
		Notes:     map[string]string{},
		Snoozed:   map[string]string{},
		History:   []HistoryEntry{},
		Settings:  Settings{},
		FirstSeen: map[string]SeenVersion{},

		SeenAdvisories: map[string]string{},
	}
}

// Store persists UserData to a JSON file under the user's app-support dir.
type Store struct {
	mu   sync.Mutex
	path string
	data *UserData
	// damaged is where a store.json that couldn't be read was moved to, until
	// the user has been told (TakeDamaged).
	damaged string
}

// PkgKey builds the stable string key used to address a package's
// favorite/tag/note/snooze state, independent of whether it's a formula or
// a cask (the two namespaces can otherwise collide on name, e.g. a formula
// and cask both called "postgresql").
func PkgKey(name string, isCask bool) string {
	if isCask {
		return "cask:" + name
	}
	return "formula:" + name
}

// NewStore opens (or creates) the on-disk store under the user's app-support
// directory.
func NewStore() (*Store, error) {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = os.TempDir()
	}
	appDir := filepath.Join(dir, "mead")
	if err := os.MkdirAll(appDir, 0755); err != nil {
		return nil, err
	}
	s := &Store{path: filepath.Join(appDir, "store.json"), data: newUserData()}
	s.load()
	return s, nil
}

// NewInMemory returns a Store with no backing file: mutations still take
// effect in memory, they just aren't persisted to disk. Used as a fallback
// when NewStore can't initialize a real config directory, so a nice-to-have
// (favorites/tags/history) doesn't block app startup.
func NewInMemory() *Store {
	return &Store{data: newUserData()}
}

// setAside moves a store.json that can't be read out of the way, so starting
// empty doesn't overwrite what the user could still recover by hand.
func (s *Store) setAside() {
	to := fmt.Sprintf("%s.broken-%s", s.path, time.Now().Format("20060102-150405"))
	for i := 2; ; i++ {
		if _, err := os.Stat(to); err != nil {
			break
		}
		to = fmt.Sprintf("%s.broken-%s-%d", s.path, time.Now().Format("20060102-150405"), i)
	}
	if err := os.Rename(s.path, to); err != nil {
		log.Printf("store: %s can't be read and couldn't be moved aside: %v", s.path, err)
		return
	}
	log.Printf("store: %s can't be read, moved to %s", s.path, to)
	s.damaged = to
}

// TakeDamaged is where the unreadable store.json was moved to when mead
// started, or blank. It says so once: asking again returns blank.
func (s *Store) TakeDamaged() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	d := s.damaged
	s.damaged = ""
	return d
}

func (s *Store) load() {
	raw, err := os.ReadFile(s.path)
	if err != nil {
		return
	}
	var d UserData
	if err := json.Unmarshal(raw, &d); err != nil {
		s.setAside()
		return
	}
	if d.Favorites == nil {
		d.Favorites = map[string]bool{}
	}
	if d.Tags == nil {
		d.Tags = map[string][]string{}
	}
	if d.Notes == nil {
		d.Notes = map[string]string{}
	}
	if d.Snoozed == nil {
		d.Snoozed = map[string]string{}
	}
	if d.History == nil {
		d.History = []HistoryEntry{}
	}
	if d.FirstSeen == nil {
		d.FirstSeen = map[string]SeenVersion{}
	}
	if d.SeenAdvisories == nil {
		d.SeenAdvisories = map[string]string{}
	}
	s.data = &d
}

// saveLocked writes the current data to disk. Caller must hold s.mu.
// If the Store has no path (e.g. the in-memory fallback used when
// NewStore fails to initialize a real config dir), persistence is
// disabled and this is a no-op: mutations still take effect in memory,
// they just aren't written to disk.
func (s *Store) saveLocked() error {
	if s.path == "" {
		return nil
	}
	raw, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return err
	}
	return writeFileAtomic(s.path, raw)
}

// writeFileAtomic writes through a temporary file in the same folder and
// renames it into place, so a crash can't leave half a file. The file is
// readable only by the user, because it holds notes and history.
func writeFileAtomic(path string, raw []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".store-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(raw)
	err = errors.Join(err, tmp.Chmod(0o600), tmp.Sync(), tmp.Close())
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// Path returns the on-disk location of the store's JSON file (empty for an
// in-memory, unpersisted store).
func (s *Store) Path() string {
	return s.path
}

func (s *Store) Snapshot() UserData {
	s.mu.Lock()
	defer s.mu.Unlock()
	// shallow copy of maps so callers can't mutate our internal state
	cp := UserData{
		Favorites: map[string]bool{},
		Tags:      map[string][]string{},
		Notes:     map[string]string{},
		Snoozed:   map[string]string{},
		History:   append([]HistoryEntry{}, s.data.History...),
		Settings:  s.data.Settings,
		FirstSeen: map[string]SeenVersion{},
	}
	maps.Copy(cp.FirstSeen, s.data.FirstSeen)
	cp.SeenAdvisories = maps.Clone(s.data.SeenAdvisories)
	maps.Copy(cp.Favorites, s.data.Favorites)
	for k, v := range s.data.Tags {
		cp.Tags[k] = append([]string{}, v...)
	}
	maps.Copy(cp.Notes, s.data.Notes)
	maps.Copy(cp.Snoozed, s.data.Snoozed)
	return cp
}

func (s *Store) ToggleFavorite(key string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.data.Favorites[key] {
		delete(s.data.Favorites, key)
	} else {
		s.data.Favorites[key] = true
	}
	return s.saveLocked()
}

func (s *Store) SetTags(key string, tags []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(tags) == 0 {
		delete(s.data.Tags, key)
	} else {
		s.data.Tags[key] = tags
	}
	return s.saveLocked()
}

func (s *Store) SetNote(key string, note string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if note == "" {
		delete(s.data.Notes, key)
	} else {
		s.data.Notes[key] = note
	}
	return s.saveLocked()
}

// InstallOptionsKey is what the options of one command on one package are
// kept under.
func InstallOptionsKey(command, name string, isCask bool) string {
	return command + ":" + PkgKey(name, isCask)
}

// InstallOptions returns the options last used for a command on a package.
func (s *Store) InstallOptions(key string) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]string{}, s.data.InstallOptions[key]...)
}

// SetInstallOptions remembers the options used, or forgets them when there
// are none.
func (s *Store) SetInstallOptions(key string, ids []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(ids) == 0 {
		if _, ok := s.data.InstallOptions[key]; !ok {
			return nil
		}
		delete(s.data.InstallOptions, key)
	} else {
		if s.data.InstallOptions == nil {
			s.data.InstallOptions = map[string][]string{}
		}
		s.data.InstallOptions[key] = append([]string{}, ids...)
	}
	return s.saveLocked()
}

func (s *Store) Snooze(key string, until time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Snoozed[key] = until.Format(time.RFC3339)
	return s.saveLocked()
}

func (s *Store) Unsnooze(key string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.data.Snoozed, key)
	return s.saveLocked()
}

// IsSnoozed reports whether a package's updates are snoozed right now.
func (s *Store) IsSnoozed(name string, isCask bool) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return SnoozeActive(s.data.Snoozed[PkgKey(name, isCask)])
}

// HasSnoozes reports whether any package is snoozed right now.
func (s *Store) HasSnoozes() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, until := range s.data.Snoozed {
		if SnoozeActive(until) {
			return true
		}
	}
	return false
}

// SnoozeActive reports whether a snooze, stored as an RFC 3339 time, hasn't ended.
func SnoozeActive(until string) bool {
	t, err := time.Parse(time.RFC3339, until)
	return err == nil && t.After(time.Now())
}

const maxHistoryEntries = 500

func (s *Store) AppendHistory(entry HistoryEntry) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.History = append(s.data.History, entry)
	if len(s.data.History) > maxHistoryEntries {
		s.data.History = s.data.History[len(s.data.History)-maxHistoryEntries:]
	}
	_ = s.saveLocked()
}

func (s *Store) ClearHistory() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.History = []HistoryEntry{}
	return s.saveLocked()
}

func (s *Store) SetCaskAppDir(dir string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.CaskAppDir = dir
	return s.saveLocked()
}

// SetIncludeCasks saves the two Updates switches.
func (s *Store) SetIncludeCasks(autoUpdating, latest bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.IncludeAutoUpdatingCasks = autoUpdating
	s.data.Settings.IncludeLatestCasks = latest
	return s.saveLocked()
}

// IncludeCasks returns the two Updates switches.
func (s *Store) IncludeCasks() (autoUpdating, latest bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.data.Settings.IncludeAutoUpdatingCasks, s.data.Settings.IncludeLatestCasks
}

// SetIntelNoticeDismissed remembers that the user has closed the Intel Mac notice.
func (s *Store) SetIntelNoticeDismissed(dismissed bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.IntelNoticeDismissed = dismissed
	return s.saveLocked()
}

// IntelNoticeDismissed reports whether the user has closed the Intel Mac notice.
func (s *Store) IntelNoticeDismissed() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.data.Settings.IntelNoticeDismissed
}

// SetSetupChecklistSeen remembers that the user has closed the first-run checklist.
func (s *Store) SetSetupChecklistSeen(seen bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.SetupChecklistSeen = seen
	return s.saveLocked()
}

// SetupChecklistSeen reports whether the user has closed the first-run checklist.
func (s *Store) SetupChecklistSeen() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.data.Settings.SetupChecklistSeen
}

// SetBrewfilePath saves the Brewfile mead keeps up to date.
func (s *Store) SetBrewfilePath(path string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.BrewfilePath = path
	return s.saveLocked()
}

// BrewfilePath is the saved Brewfile, or blank.
func (s *Store) BrewfilePath() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.data.Settings.BrewfilePath
}

// SetDiscoverEnabled turns Discover's downloads on or off.
func (s *Store) SetDiscoverEnabled(on bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.DiscoverOff = !on
	return s.saveLocked()
}

// DiscoverEnabled reports whether Discover may download analytics.
func (s *Store) DiscoverEnabled() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return !s.data.Settings.DiscoverOff
}

// SetPreviewLookups turns mead's own size lookups for the install preview on or off.
func (s *Store) SetPreviewLookups(on bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.PreviewLookupsOff = !on
	return s.saveLocked()
}

// PreviewLookups reports whether the install preview may look up sizes.
func (s *Store) PreviewLookups() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return !s.data.Settings.PreviewLookupsOff
}

// SetSnapshots chooses whether mead snapshots on its own and how many it keeps.
// A keep of 0 or less means the default.
func (s *Store) SetSnapshots(auto bool, keep int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.SnapshotsOff = !auto
	s.data.Settings.SnapshotsKeep = max(keep, 0)
	return s.saveLocked()
}

// Snapshots is whether mead snapshots on its own, and how many it keeps (0 for the default).
func (s *Store) Snapshots() (auto bool, keep int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return !s.data.Settings.SnapshotsOff, s.data.Settings.SnapshotsKeep
}

// Dir is the folder mead keeps its data in, or "" for a store with no file.
func (s *Store) Dir() string {
	if s.path == "" {
		return ""
	}
	return filepath.Dir(s.path)
}

// SetCaskSkipped says whether the check for missing apps ignores a cask.
func (s *Store) SetCaskSkipped(name string, skip bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	kept := make([]string, 0, len(s.data.Settings.SkippedCasks)+1)
	for _, n := range s.data.Settings.SkippedCasks {
		if n != name {
			kept = append(kept, n)
		}
	}
	if skip {
		kept = append(kept, name)
	}
	slices.Sort(kept)
	s.data.Settings.SkippedCasks = kept
	return s.saveLocked()
}

// SkippedCasks are the casks the check for missing apps ignores.
func (s *Store) SkippedCasks() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]string(nil), s.data.Settings.SkippedCasks...)
}

func (s *Store) CaskAppDir() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.data.Settings.CaskAppDir
}

// SetAssistant saves whether the chat is on and which agent it uses.
func (s *Store) SetAssistant(on bool, agent string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.AssistantOn = on
	s.data.Settings.AssistantAgent = agent
	return s.saveLocked()
}

// Assistant is whether the chat is on and which agent it uses.
func (s *Store) Assistant() (on bool, agent string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.data.Settings.AssistantOn, s.data.Settings.AssistantAgent
}

// HouseRules is the user's list and whether it is in use. A file edited by
// hand can't get past the limits: what can't be used is dropped.
func (s *Store) HouseRules() (rules []string, on bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return houserules.Tidy(s.data.Settings.HouseRules), !s.data.Settings.HouseRulesOff
}

// SetHouseRules saves the list and whether it is in use. A list over the
// limits, or with a bad rule, is refused and nothing changes.
func (s *Store) SetHouseRules(rules []string, on bool) error {
	clean, err := houserules.CleanAll(rules)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.HouseRules = clean
	s.data.Settings.HouseRulesOff = !on
	return s.saveLocked()
}

// CustomAgents are the assistants the user added.
func (s *Store) CustomAgents() []CustomAgent {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]CustomAgent, 0, len(s.data.Settings.CustomAgents))
	for _, a := range s.data.Settings.CustomAgents {
		out = append(out, cloneAgent(a))
	}
	return out
}

func cloneAgent(a CustomAgent) CustomAgent {
	a.Args = append([]string{}, a.Args...)
	env := make(map[string]string, len(a.Env))
	for k, v := range a.Env {
		env[k] = v
	}
	a.Env = env
	return a
}

// SaveCustomAgent adds an assistant, or replaces the one with the same ID.
func (s *Store) SaveCustomAgent(a CustomAgent) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.data.Settings.CustomAgents
	for i := range list {
		if list[i].ID == a.ID {
			list[i] = cloneAgent(a)
			return s.saveLocked()
		}
	}
	s.data.Settings.CustomAgents = append(list, cloneAgent(a))
	return s.saveLocked()
}

// RemoveCustomAgent forgets the assistant with this ID. It reports whether
// there was one.
func (s *Store) RemoveCustomAgent(id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.data.Settings.CustomAgents
	for i := range list {
		if list[i].ID == id {
			s.data.Settings.CustomAgents = append(list[:i:i], list[i+1:]...)
			return true, s.saveLocked()
		}
	}
	return false, nil
}

// MaxCoolOffDays is the longest wait the store accepts.
const MaxCoolOffDays = 90

func (s *Store) SetCoolOffDays(days int) error {
	if days < 0 || days > MaxCoolOffDays {
		return fmt.Errorf("the wait must be from 0 to %d days", MaxCoolOffDays)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.CoolOffDays = days
	return s.saveLocked()
}

func (s *Store) CoolOffDays() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.data.Settings.CoolOffDays
}

// Update changes the data in one locked step and saves it. mead's own code
// uses it for changes that touch several parts together, such as merging a
// bundle from another Mac.
func (s *Store) Update(change func(*UserData)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	change(s.data)
	return s.saveLocked()
}

// seenKeepDays is how long a package that's no longer outdated is remembered.
const seenKeepDays = 90

// NoteVersions records the latest versions of what's outdated. A version that's
// new, or different from the one noted before, is first seen now. Packages
// not listed keep their record for a while: a list without the auto-updating
// casks doesn't mean they've been upgraded.
func (s *Store) NoteVersions(latest []SeenVersion, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	listed := make(map[string]bool, len(latest))
	for _, v := range latest {
		listed[v.Key] = true
	}
	// Only what's no longer listed is forgotten after a while. A package that
	// stays outdated keeps its first-seen time however long that is.
	next := make(map[string]SeenVersion, len(latest))
	for key, old := range s.data.FirstSeen {
		if t, err := time.Parse(time.RFC3339, old.At); listed[key] || (err == nil && now.Sub(t) < seenKeepDays*24*time.Hour) {
			next[key] = old
		}
	}
	for _, v := range latest {
		if old, ok := next[v.Key]; ok && old.Version == v.Version {
			continue
		}
		next[v.Key] = SeenVersion{Version: v.Version, At: now.Format(time.RFC3339)}
	}
	if maps.Equal(next, s.data.FirstSeen) {
		return nil
	}
	s.data.FirstSeen = next
	return s.saveLocked()
}

// FirstSeen is when mead first saw that version of a package, if it has.
func (s *Store) FirstSeen(key, version string) (time.Time, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return FirstSeenIn(s.data.FirstSeen, key, version)
}

// FirstSeenIn is FirstSeen on a copy of the data.
func FirstSeenIn(seen map[string]SeenVersion, key, version string) (time.Time, bool) {
	v, ok := seen[key]
	if !ok || v.Version != version {
		return time.Time{}, false
	}
	t, err := time.Parse(time.RFC3339, v.At)
	return t, err == nil
}

// ClearAll resets everything mead has persisted locally (favorites, tags,
// notes, snoozes, history) but keeps app-level Settings, since "clear my
// data" shouldn't also reset preferences like the cask install directory.
func (s *Store) ClearAll() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	settings, seen, advisories := s.data.Settings, s.data.FirstSeen, s.data.SeenAdvisories
	s.data = newUserData()
	s.data.Settings = settings
	s.data.FirstSeen = seen
	s.data.SeenAdvisories = advisories
	return s.saveLocked()
}

// looksLikeUserData reports whether data appears to be a genuine UserData
// export rather than unrelated/garbage JSON that happened to unmarshal
// without error (e.g. `{}`, or some other JSON object entirely). A real
// export -- built from Snapshot, which always initializes its maps and
// slice rather than leaving them nil -- serializes them as `{}`/`[]`, never
// omits them, so every collection field comes back non-nil after
// Unmarshal. Garbage or unrelated JSON leaves them all nil.
func looksLikeUserData(data UserData) bool {
	return data.Favorites != nil || data.Tags != nil || data.Notes != nil || data.Snoozed != nil || data.History != nil
}

// Import replaces the store's favorites, tags, notes, snoozes, and history
// with the contents of an imported backup (as produced by Snapshot/Export),
// but -- mirroring ClearAll's reasoning -- leaves the current app-level
// Settings (e.g. the cask install directory) untouched: restoring someone
// else's backup, or an older one of your own, replacing a machine-local
// preference like that would be surprising.
//
// Rejects data that doesn't look like a genuine UserData export (see
// looksLikeUserData) and leaves existing state completely untouched in
// that case.
func (s *Store) Import(data UserData) error {
	if !looksLikeUserData(data) {
		return fmt.Errorf("that file doesn't look like a mead data export")
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	nd := data
	if nd.Favorites == nil {
		nd.Favorites = map[string]bool{}
	}
	if nd.Tags == nil {
		nd.Tags = map[string][]string{}
	}
	if nd.Notes == nil {
		nd.Notes = map[string]string{}
	}
	if nd.Snoozed == nil {
		nd.Snoozed = map[string]string{}
	}
	if nd.History == nil {
		nd.History = []HistoryEntry{}
	}
	nd.Settings = s.data.Settings   // keep current Settings, not the imported ones
	nd.FirstSeen = s.data.FirstSeen // and what mead has seen on this Mac
	nd.SeenAdvisories = s.data.SeenAdvisories
	nd.InstallOptions = s.data.InstallOptions

	s.data = &nd
	return s.saveLocked()
}

// VulnWatchChoices are the check intervals Settings offers, in hours.
var VulnWatchChoices = []int{6, 12, 24, 168}

// DefaultVulnWatchHours is the interval used until the user picks one.
const DefaultVulnWatchHours = 24

// VulnWatch is whether the background vulnerability check is on, how often
// it runs, in hours, and when it last finished (zero if never).
func (s *Store) VulnWatch() (on bool, hours int, last time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.data.Settings
	hours = st.VulnWatchHours
	if hours == 0 {
		hours = DefaultVulnWatchHours
	}
	last, _ = time.Parse(time.RFC3339, st.VulnWatchLast)
	return st.VulnWatchOn, hours, last
}

// SetVulnWatch turns the check on or off and sets how often it runs. Turning
// it on again forgets what it had noted, so the first check starts afresh and
// stays quiet about what is already there.
func (s *Store) SetVulnWatch(on bool, hours int) error {
	if !slices.Contains(VulnWatchChoices, hours) {
		return fmt.Errorf("check every %v hours", VulnWatchChoices)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	st := &s.data.Settings
	if on && !st.VulnWatchOn {
		st.VulnWatchBaselined = false
		st.VulnWatchLast = ""
	}
	st.VulnWatchOn, st.VulnWatchHours = on, hours
	return s.saveLocked()
}

// NoteVulnChecked records when a check finished.
func (s *Store) NoteVulnChecked(at time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings.VulnWatchLast = at.Format(time.RFC3339)
	return s.saveLocked()
}

// NoteAdvisories takes the open advisories a check found, as
// "<package>|<advisory ID>", and returns the ones mead hasn't seen before.
// The first call after the check is turned on only notes them and returns
// none. Advisories no longer open are forgotten.
func (s *Store) NoteAdvisories(current []string, now time.Time) (fresh []string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := make(map[string]string, len(current))
	for _, key := range current {
		if at, ok := s.data.SeenAdvisories[key]; ok {
			next[key] = at
			continue
		}
		next[key] = now.Format(time.RFC3339)
		if s.data.Settings.VulnWatchBaselined {
			fresh = append(fresh, key)
		}
	}
	s.data.SeenAdvisories = next
	s.data.Settings.VulnWatchBaselined = true
	return fresh, s.saveLocked()
}
