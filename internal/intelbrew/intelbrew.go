// Package intelbrew reads an Intel Homebrew that is still in /usr/local on an
// Apple Silicon Mac, usually carried over from an old Mac with Migration
// Assistant or installed under Rosetta.
//
// It only reads folders: the Cellar, the Caskroom and the taps, with the
// receipts Homebrew leaves in each keg. It never runs the old brew, never
// removes anything and never runs sudo. Where there is something to remove
// it gives the commands for the user to run themselves.
package intelbrew

import (
	"context"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"

	"mead/internal/brew"
)

// Prefix is where Homebrew for Intel installs.
const Prefix = "/usr/local"

// ArmPrefix is where Homebrew for Apple Silicon installs.
const ArmPrefix = "/opt/homebrew"

// Formula is a formula in the Intel Homebrew's Cellar.
type Formula struct {
	Name    string `json:"name"`
	Version string `json:"version"`
	// Tap is where it came from, such as "homebrew/core" or "user/tools".
	Tap string `json:"tap"`
	// OnRequest is false for a formula that was only installed because
	// another one needs it. A move leaves those to Homebrew.
	OnRequest bool `json:"onRequest"`
	// Built is true when it was built from source rather than poured from a bottle.
	Built bool `json:"built"`
}

// Cask is a cask in the Caskroom.
type Cask struct {
	Name    string `json:"name"`
	Version string `json:"version"`
}

// Scan is what an Intel Homebrew holds.
type Scan struct {
	// Prefix is the folder that was read.
	Prefix string `json:"prefix"`
	// Found is true when a Homebrew is installed there.
	Found    bool      `json:"found"`
	Formulae []Formula `json:"formulae"`
	Casks    []Cask    `json:"casks"`
	// Taps are the taps other than Homebrew's own.
	Taps []string `json:"taps"`
}

// OnRequest are the formulae that were installed on purpose.
func (s Scan) OnRequest() []Formula {
	out := []Formula{}
	for _, f := range s.Formulae {
		if f.OnRequest {
			out = append(out, f)
		}
	}
	return out
}

// Detect reports whether a Homebrew is installed at prefix: its brew program
// or its repository folder is there.
func Detect(prefix string) bool {
	if st, err := os.Stat(filepath.Join(prefix, "bin", "brew")); err == nil && !st.IsDir() {
		return true
	}
	st, err := os.Stat(filepath.Join(prefix, "Homebrew"))
	return err == nil && st.IsDir()
}

// Read lists what the Homebrew at prefix has installed. It reads folders and
// receipts only. A prefix with no Homebrew gives Found false and nothing else.
func Read(prefix string) Scan {
	s := Scan{Prefix: prefix, Formulae: []Formula{}, Casks: []Cask{}, Taps: []string{}}
	if !Detect(prefix) {
		return s
	}
	s.Found = true
	s.Formulae = readCellar(filepath.Join(prefix, "Cellar"))
	s.Casks = readCaskroom(filepath.Join(prefix, "Caskroom"))
	s.Taps = readTaps(filepath.Join(prefix, "Library", "Taps"))
	return s
}

func subdirs(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") {
			continue
		}
		// A link to a folder counts, as in /usr/local/Cellar/python@3.12 on some Macs.
		if st, err := os.Stat(filepath.Join(dir, e.Name())); err == nil && st.IsDir() {
			out = append(out, e.Name())
		}
	}
	sort.Strings(out)
	return out
}

type receipt struct {
	OnRequest *bool `json:"installed_on_request"`
	AsDep     *bool `json:"installed_as_dependency"`
	Poured    *bool `json:"poured_from_bottle"`
	Source    struct {
		Tap string `json:"tap"`
	} `json:"source"`
}

func readCellar(dir string) []Formula {
	out := []Formula{}
	for _, name := range subdirs(dir) {
		versions := subdirs(filepath.Join(dir, name))
		if len(versions) == 0 {
			continue
		}
		version := versions[len(versions)-1]
		f := Formula{Name: name, Version: version, Tap: "homebrew/core", OnRequest: true}
		b, err := os.ReadFile(filepath.Join(dir, name, version, "INSTALL_RECEIPT.json"))
		if err == nil {
			var r receipt
			if json.Unmarshal(b, &r) == nil {
				if r.Source.Tap != "" {
					f.Tap = strings.ToLower(r.Source.Tap)
				}
				// Receipts from before Homebrew kept this say nothing, and
				// those formulae are taken to be wanted.
				switch {
				case r.OnRequest != nil:
					f.OnRequest = *r.OnRequest
				case r.AsDep != nil:
					f.OnRequest = !*r.AsDep
				}
				f.Built = r.Poured != nil && !*r.Poured
			}
		}
		out = append(out, f)
	}
	return out
}

func readCaskroom(dir string) []Cask {
	out := []Cask{}
	for _, name := range subdirs(dir) {
		c := Cask{Name: name}
		if versions := subdirs(filepath.Join(dir, name)); len(versions) > 0 {
			c.Version = versions[len(versions)-1]
		}
		out = append(out, c)
	}
	return out
}

// ownTaps are Homebrew's own taps. Their packages are in the standard lists.
var ownTaps = []string{
	"homebrew/core", "homebrew/cask", "homebrew/bundle", "homebrew/services", "homebrew/cask-fonts",
	"homebrew/cask-versions", "homebrew/cask-drivers", "homebrew/command-not-found",
}

func readTaps(dir string) []string {
	out := []string{}
	for _, org := range subdirs(dir) {
		for _, repo := range subdirs(filepath.Join(dir, org)) {
			short, ok := strings.CutPrefix(repo, "homebrew-")
			if !ok || short == "" {
				continue
			}
			tap := strings.ToLower(org + "/" + short)
			if !slices.Contains(ownTaps, tap) {
				out = append(out, tap)
			}
		}
	}
	return out
}

// Brewfile is a Brewfile for what the Intel Homebrew has: its own taps, the
// formulae that were installed on purpose and the casks. A formula from a tap
// is written with the tap's name in front, as brew bundle does.
func (s Scan) Brewfile() string {
	var b strings.Builder
	for _, t := range s.Taps {
		if brew.ValidName(t) == nil {
			b.WriteString("tap \"" + t + "\"\n")
		}
	}
	for _, f := range s.OnRequest() {
		name := f.Name
		if f.Tap != "" && f.Tap != "homebrew/core" {
			name = f.Tap + "/" + f.Name
		}
		if brew.ValidName(name) == nil {
			b.WriteString("brew \"" + name + "\"\n")
		}
	}
	for _, c := range s.Casks {
		if brew.ValidName(c.Name) == nil {
			b.WriteString("cask \"" + c.Name + "\"\n")
		}
	}
	return b.String()
}

// sizedDirs are the folders of a prefix that Homebrew itself owns, which an
// uninstall removes.
var sizedDirs = []string{"Cellar", "Caskroom", "Homebrew", "Library", "opt", "var/homebrew"}

// Size adds up the bytes in the folders an uninstall would remove. It reads
// file sizes only, never follows links, and stops when ctx is done.
func Size(ctx context.Context, prefix string) (int64, error) {
	var total int64
	for _, d := range sizedDirs {
		err := filepath.WalkDir(filepath.Join(prefix, d), func(_ string, e fs.DirEntry, err error) error {
			if cerr := ctx.Err(); cerr != nil {
				return cerr
			}
			if err != nil || e.Type()&fs.ModeSymlink != 0 || e.IsDir() {
				return nil
			}
			if info, err := e.Info(); err == nil {
				total += info.Size()
			}
			return nil
		})
		if err != nil {
			return total, err
		}
	}
	return total, nil
}
