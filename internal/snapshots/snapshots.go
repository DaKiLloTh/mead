// Package snapshots keeps dated copies of what is installed: a Brewfile from
// `brew bundle dump`, and next to it a small JSON file with the version of
// every installed package, so a later look can say what was added, removed
// and updated. Everything stays in a folder on this Mac, in mead's own data
// folder. Nothing in it is sent anywhere.
package snapshots

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"mead/internal/brew"
)

// Why a snapshot was taken.
const (
	ReasonManual     = "manual"
	ReasonAuto       = "auto"
	ReasonUpgradeAll = "upgradeAll"
)

const (
	// DefaultKeep is how many snapshots mead keeps unless told otherwise.
	DefaultKeep = 30
	// MaxKeep is the most it can be told to keep.
	MaxKeep = 365
	// maxBrewfile is the largest Brewfile a snapshot holds.
	maxBrewfile = 1 << 20
	// FolderName is the folder inside mead's data folder.
	FolderName = "snapshots"
)

// maxTotal caps the folder. The oldest snapshots go first. A variable so a test can lower it.
var maxTotal int64 = 64 << 20

// DefaultDir is where mead keeps snapshots: next to its other data.
func DefaultDir() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = os.TempDir()
	}
	return filepath.Join(dir, "mead", FolderName)
}

// Pkg is an installed package as it was when the snapshot was taken.
type Pkg struct {
	Name    string `json:"name"`
	Cask    bool   `json:"cask"`
	Version string `json:"version"`
	Tap     string `json:"tap,omitempty"`
	Pinned  bool   `json:"pinned,omitempty"`
}

// Counts is how many entries of each kind the Brewfile lists.
type Counts struct {
	Formulae int `json:"formulae"`
	Casks    int `json:"casks"`
	Taps     int `json:"taps"`
	Mas      int `json:"mas"`
	Vscode   int `json:"vscode"`
	Other    int `json:"other"`
}

// Change is what differs from the snapshot before this one.
type Change struct {
	// First is true for the oldest snapshot, which has nothing before it.
	First   bool `json:"first"`
	Added   int  `json:"added"`
	Removed int  `json:"removed"`
	Updated int  `json:"updated"`
}

// None is true when nothing differs.
func (c Change) None() bool { return !c.First && c.Added+c.Removed+c.Updated == 0 }

// Info describes one snapshot.
type Info struct {
	ID     string    `json:"id"`
	Taken  time.Time `json:"taken"`
	Reason string    `json:"reason"`
	Counts Counts    `json:"counts"`
	Change Change    `json:"change"`
	// Bytes is the size of its files.
	Bytes int64 `json:"bytes"`
}

// Summary is Info.Change in words, for an assistant.
func (i Info) Summary() string {
	c := i.Change
	switch {
	case c.First:
		return "first snapshot"
	case c.None():
		return "nothing changed since the one before"
	}
	var parts []string
	if c.Added > 0 {
		parts = append(parts, fmt.Sprintf("%d added", c.Added))
	}
	if c.Removed > 0 {
		parts = append(parts, fmt.Sprintf("%d removed", c.Removed))
	}
	if c.Updated > 0 {
		parts = append(parts, fmt.Sprintf("%d updated", c.Updated))
	}
	return strings.Join(parts, ", ") + " since the one before"
}

// Snapshot is one snapshot, read in full.
type Snapshot struct {
	Info
	Brewfile string `json:"-"`
	Pkgs     []Pkg  `json:"-"`
}

// sidecar is the JSON file next to the Brewfile.
type sidecar struct {
	Info
	Pkgs []Pkg `json:"pkgs"`
}

var idPattern = regexp.MustCompile(`^\d{8}-\d{6}(-\d{1,3})?$`)

// ValidID reports whether id looks like one mead made, so it can't name a path.
func ValidID(id string) bool { return idPattern.MatchString(id) }

// Input is what to save.
type Input struct {
	// Brewfile is the text of `brew bundle dump`.
	Brewfile string
	// Pkgs is everything installed.
	Pkgs   []brew.BrewPackage
	Reason string
	Now    time.Time
}

// Take saves a snapshot in dir and keeps only the newest keep of them. A
// keep of 0 or less means DefaultKeep.
func Take(dir string, in Input, keep int) (Info, error) {
	if len(in.Brewfile) > maxBrewfile {
		return Info{}, fmt.Errorf("the Brewfile is over %d bytes, which is too big for a snapshot", maxBrewfile)
	}
	if strings.ContainsRune(in.Brewfile, 0) {
		return Info{}, errors.New("the Brewfile isn't text")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return Info{}, err
	}
	now := in.Now
	if now.IsZero() {
		now = time.Now()
	}
	prev := Latest(dir)
	id := newID(dir, now)
	info := Info{ID: id, Taken: now.Truncate(time.Second), Reason: in.Reason, Counts: countsOf(in.Brewfile)}
	pkgs := pkgsOf(in.Pkgs)
	snap := Snapshot{Info: info, Brewfile: in.Brewfile, Pkgs: pkgs}
	if prev == nil {
		snap.Change.First = true
	} else {
		old, err := Get(dir, prev.ID)
		if err == nil {
			d := Compare(old, in.Brewfile, pkgs)
			snap.Change = Change{Added: len(d.Added), Removed: len(d.Removed), Updated: len(d.Updated)}
		}
	}
	data, err := json.MarshalIndent(sidecar{Info: snap.Info, Pkgs: pkgs}, "", " ")
	if err != nil {
		return Info{}, err
	}
	// The Brewfile first: a sidecar without a Brewfile is skipped, and the
	// other way round would list a snapshot that has nothing to restore.
	if err := writeAtomic(filepath.Join(dir, id+".Brewfile"), []byte(in.Brewfile)); err != nil {
		return Info{}, err
	}
	if err := writeAtomic(filepath.Join(dir, id+".json"), data); err != nil {
		_ = os.Remove(filepath.Join(dir, id+".Brewfile"))
		return Info{}, err
	}
	snap.Bytes = int64(len(in.Brewfile) + len(data))
	Prune(dir, keep)
	return snap.Info, nil
}

func newID(dir string, now time.Time) string {
	base := now.Format("20060102-150405")
	id := base
	for i := 2; exists(filepath.Join(dir, id+".json")); i++ {
		id = fmt.Sprintf("%s-%d", base, i)
	}
	return id
}

func exists(p string) bool { _, err := os.Stat(p); return err == nil }

// writeAtomic writes through a temporary file, so a crash leaves no half file.
// It doesn't use the dry run switch: a snapshot only writes mead's own folder.
func writeAtomic(file string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(file), ".snapshot-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Chmod(0o600); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), file)
}

func pkgsOf(in []brew.BrewPackage) []Pkg {
	out := make([]Pkg, 0, len(in))
	for _, p := range in {
		if !p.Installed {
			continue
		}
		out = append(out, Pkg{Name: p.Name, Cask: p.IsCask, Version: p.InstalledVersion, Tap: p.Tap, Pinned: p.Pinned})
	}
	slices.SortFunc(out, func(a, b Pkg) int {
		if a.Cask != b.Cask {
			if a.Cask {
				return 1
			}
			return -1
		}
		return strings.Compare(a.Name, b.Name)
	})
	return out
}

func countsOf(brewfile string) Counts {
	var c Counts
	for _, e := range brew.ParseBrewfile(brewfile) {
		switch e.Kind {
		case "brew":
			c.Formulae++
		case "cask":
			c.Casks++
		case "tap":
			c.Taps++
		case "mas":
			c.Mas++
		case "vscode":
			c.Vscode++
		default:
			c.Other++
		}
	}
	return c
}

// List returns the snapshots in dir, newest first. A snapshot whose files are
// missing or can't be read is left out.
func List(dir string) []Info {
	files, _ := filepath.Glob(filepath.Join(dir, "*.json"))
	out := []Info{}
	for _, f := range files {
		id := strings.TrimSuffix(filepath.Base(f), ".json")
		if !ValidID(id) {
			continue
		}
		s, err := read(dir, id, false)
		if err != nil {
			continue
		}
		out = append(out, s.Info)
	}
	slices.SortFunc(out, func(a, b Info) int {
		if c := b.Taken.Compare(a.Taken); c != 0 {
			return c
		}
		return strings.Compare(b.ID, a.ID)
	})
	return out
}

// Latest is the newest snapshot, or nil.
func Latest(dir string) *Info {
	if l := List(dir); len(l) > 0 {
		return &l[0]
	}
	return nil
}

// Get reads one snapshot.
func Get(dir, id string) (*Snapshot, error) { return read(dir, id, true) }

func read(dir, id string, full bool) (*Snapshot, error) {
	if !ValidID(id) {
		return nil, fmt.Errorf("%q isn't a snapshot", id)
	}
	b, err := os.ReadFile(filepath.Join(dir, id+".json"))
	if err != nil {
		return nil, fmt.Errorf("there is no snapshot %s", id)
	}
	var sc sidecar
	if err := json.Unmarshal(b, &sc); err != nil {
		return nil, fmt.Errorf("snapshot %s can't be read", id)
	}
	st, err := os.Stat(filepath.Join(dir, id+".Brewfile"))
	if err != nil {
		return nil, fmt.Errorf("snapshot %s has no Brewfile", id)
	}
	s := &Snapshot{Info: sc.Info, Pkgs: sc.Pkgs}
	s.ID = id // the file name wins over what the file says
	s.Bytes = int64(len(b)) + st.Size()
	if full {
		text, err := os.ReadFile(filepath.Join(dir, id+".Brewfile"))
		if err != nil {
			return nil, err
		}
		s.Brewfile = string(text)
	}
	return s, nil
}

// Delete removes a snapshot.
func Delete(dir, id string) error {
	if !ValidID(id) {
		return fmt.Errorf("%q isn't a snapshot", id)
	}
	if !exists(filepath.Join(dir, id+".json")) {
		return fmt.Errorf("there is no snapshot %s", id)
	}
	err1 := os.Remove(filepath.Join(dir, id+".json"))
	err2 := os.Remove(filepath.Join(dir, id+".Brewfile"))
	if err1 != nil {
		return err1
	}
	if err2 != nil && !errors.Is(err2, os.ErrNotExist) {
		return err2
	}
	return nil
}

// Prune keeps the newest keep snapshots, and no more than maxTotal bytes
// (never dropping the newest). It returns how many it removed.
func Prune(dir string, keep int) int {
	if keep <= 0 {
		keep = DefaultKeep
	}
	keep = min(keep, MaxKeep)
	all := List(dir)
	removed := 0
	// Keep the newest, as many as fit under the size cap, and at least one.
	var total int64
	for i, s := range all {
		total += s.Bytes
		if i < keep && (i == 0 || total <= maxTotal) {
			continue
		}
		if Delete(dir, s.ID) == nil {
			removed++
		}
	}
	return removed
}

// Item is one Brewfile entry.
type Item struct {
	// Kind is the Brewfile keyword: tap, brew, cask, mas, vscode...
	Kind string `json:"kind"`
	Name string `json:"name"`
}

// Update is a package whose version differs.
type Update struct {
	Name string `json:"name"`
	Cask bool   `json:"cask"`
	// From is the version in the snapshot and To is the one installed now.
	From string `json:"from"`
	To   string `json:"to"`
}

// Diff is how this Mac differs from a snapshot.
type Diff struct {
	Info Info `json:"info"`
	// Added is on this Mac now but wasn't in the snapshot.
	Added []Item `json:"added"`
	// Removed was in the snapshot but is gone from this Mac.
	Removed []Item `json:"removed"`
	// Updated are packages in both whose version changed.
	Updated []Update `json:"updated"`
	// Same counts the entries that match.
	Same int `json:"same"`
}

func itemKey(it Item) string { return it.Kind + "\x00" + brew.NormalBrewfileName(it.Name) }

func itemsOf(brewfile string) []Item {
	var out []Item
	for _, e := range brew.ParseBrewfile(brewfile) {
		out = append(out, Item{Kind: e.Kind, Name: e.Name})
	}
	return out
}

func readKinds(items []Item) []Item {
	return slices.DeleteFunc(items, func(it Item) bool {
		return !slices.Contains([]string{"tap", "brew", "cask", "mas"}, it.Kind)
	})
}

// kindRank puts taps first, as a Brewfile does.
func kindRank(kind string) int {
	i := slices.Index([]string{"tap", "brew", "cask", "mas", "vscode"}, kind)
	if i < 0 {
		return 99
	}
	return i
}

func sortItems(items []Item) {
	slices.SortFunc(items, func(a, b Item) int {
		if r := kindRank(a.Kind) - kindRank(b.Kind); r != 0 {
			return r
		}
		if r := strings.Compare(a.Kind, b.Kind); r != 0 {
			return r
		}
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
}

// Compare says how this Mac (its Brewfile and installed packages) differs
// from the snapshot.
func Compare(snap *Snapshot, nowBrewfile string, nowPkgs []Pkg) Diff {
	d := Diff{Info: snap.Info, Added: []Item{}, Removed: []Item{}, Updated: []Update{}}
	// Snapshots read only Homebrew's own state and the App Store, so entries
	// an older snapshot has for other package managers are not compared.
	then, now := readKinds(itemsOf(snap.Brewfile)), readKinds(itemsOf(nowBrewfile))
	thenSet, nowSet := map[string]bool{}, map[string]bool{}
	for _, it := range then {
		thenSet[itemKey(it)] = true
	}
	for _, it := range now {
		nowSet[itemKey(it)] = true
		if !thenSet[itemKey(it)] {
			d.Added = append(d.Added, it)
		}
	}
	for _, it := range then {
		if nowSet[itemKey(it)] {
			d.Same++
		} else {
			d.Removed = append(d.Removed, it)
		}
	}
	sortItems(d.Added)
	sortItems(d.Removed)
	have := map[string]string{}
	for _, p := range nowPkgs {
		have[pkgKey(p.Name, p.Cask)] = p.Version
	}
	for _, p := range snap.Pkgs {
		to, ok := have[pkgKey(p.Name, p.Cask)]
		if ok && to != p.Version && p.Version != "" && to != "" {
			d.Updated = append(d.Updated, Update{Name: p.Name, Cask: p.Cask, From: p.Version, To: to})
		}
	}
	slices.SortFunc(d.Updated, func(a, b Update) int { return strings.Compare(a.Name, b.Name) })
	return d
}

// CompareNow is Compare for a Brewfile and the packages as brew reports them.
func CompareNow(snap *Snapshot, nowBrewfile string, now []brew.BrewPackage) Diff {
	return Compare(snap, nowBrewfile, pkgsOf(now))
}

func pkgKey(name string, cask bool) string {
	if cask {
		return "cask:" + path.Base(name)
	}
	return "formula:" + path.Base(name)
}
