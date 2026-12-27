// Package move packs what a Mac has (the Brewfile and mead's own data) into
// one zip file, and reads such a file back on another Mac. The file is
// untrusted input: it is checked for size, shape and a Brewfile that holds
// nothing but package lines before anything is planned from it.
package move

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Format is the layout this version of mead writes and reads. A bundle with a
// higher number was made by a newer mead.
const Format = 1

// The files inside the zip.
const (
	FileManifest = "manifest.json"
	FileBrewfile = "Brewfile"
	FileData     = "mead-data.json"
)

const (
	// MaxBundleSize is the largest zip mead opens.
	MaxBundleSize = 16 << 20
	maxFileSize   = 8 << 20
	maxEntries    = 8
)

// ErrNewer means the bundle came from a newer mead than this one.
var ErrNewer = errors.New("this bundle was made by a newer mead: update mead, then open it again")

// Manifest says what the bundle is and where it came from.
type Manifest struct {
	Format     int    `json:"format"`
	App        string `json:"app"`
	AppVersion string `json:"appVersion"`
	CreatedAt  string `json:"createdAt"`
	// Arch is the CPU of the Mac it came from: "arm64" or "x86_64".
	Arch string `json:"arch"`
	// HasData is true when mead's own data is in the bundle.
	HasData bool `json:"hasData"`
}

// PinRef is a package whose version is pinned.
type PinRef struct {
	Name string `json:"name"`
	Cask bool   `json:"cask"`
}

// Settings are the mead settings that make sense on any Mac. Folders, the
// kept Brewfile's path, which assistant is chosen and notices that were
// dismissed belong to the Mac they were set on, so they are left out.
type Settings struct {
	IncludeAutoUpdatingCasks bool `json:"includeAutoUpdatingCasks"`
	IncludeLatestCasks       bool `json:"includeLatestCasks"`
	CoolOffDays              int  `json:"coolOffDays"`
	DiscoverOff              bool `json:"discoverOff"`
}

// Data is mead's own data. Keys are the store's package keys, such as
// "formula:wget" or "cask:firefox".
type Data struct {
	Favorites []string            `json:"favorites"`
	Tags      map[string][]string `json:"tags"`
	Notes     map[string]string   `json:"notes"`
	// Held are the updates the user is waiting on, with when each wait ends.
	Held     map[string]string `json:"held"`
	Pins     []PinRef          `json:"pins"`
	Services []string          `json:"services"`
	Settings Settings          `json:"settings"`
}

// Bundle is what the zip holds.
type Bundle struct {
	Manifest Manifest
	Brewfile string
	Data     Data
}

// NewManifest describes a bundle made now.
func NewManifest(appVersion, arch string, hasData bool) Manifest {
	return Manifest{
		Format: Format, App: "mead", AppVersion: appVersion, Arch: arch,
		CreatedAt: time.Now().UTC().Format(time.RFC3339), HasData: hasData,
	}
}

// Marshal packs a bundle into zip bytes. The Brewfile is checked first, so
// mead never writes a bundle it would refuse to open.
func Marshal(b Bundle) ([]byte, error) {
	if err := CheckBrewfile(b.Brewfile); err != nil {
		return nil, err
	}
	b.Manifest.Format, b.Manifest.App = Format, "mead"
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	add := func(name string, content []byte) error {
		w, err := zw.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate, Modified: time.Now()})
		if err != nil {
			return err
		}
		_, err = w.Write(content)
		return err
	}
	manifest, err := json.MarshalIndent(b.Manifest, "", "  ")
	if err != nil {
		return nil, err
	}
	if err := add(FileManifest, manifest); err != nil {
		return nil, err
	}
	if err := add(FileBrewfile, []byte(b.Brewfile)); err != nil {
		return nil, err
	}
	if b.Manifest.HasData {
		data, err := json.MarshalIndent(b.Data.normal(), "", "  ")
		if err != nil {
			return nil, err
		}
		if err := add(FileData, data); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// normal makes every collection non-nil so the file always spells them out.
func (d Data) normal() Data {
	if d.Favorites == nil {
		d.Favorites = []string{}
	}
	if d.Tags == nil {
		d.Tags = map[string][]string{}
	}
	if d.Notes == nil {
		d.Notes = map[string]string{}
	}
	if d.Held == nil {
		d.Held = map[string]string{}
	}
	if d.Pins == nil {
		d.Pins = []PinRef{}
	}
	if d.Services == nil {
		d.Services = []string{}
	}
	return d
}

// WriteFile packs a bundle and saves it, through a temporary file so a crash
// never leaves half a zip.
func WriteFile(path string, b Bundle) error {
	raw, err := Marshal(b)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".mead-move-*")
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

// ReadFile opens a bundle from disk.
func ReadFile(path string) (*Bundle, error) {
	st, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	if !st.Mode().IsRegular() {
		return nil, errors.New("that isn't a file")
	}
	if st.Size() > MaxBundleSize {
		return nil, fmt.Errorf("that file is over %d MB, so it isn't a mead bundle", MaxBundleSize>>20)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return Read(raw)
}

// Read opens a bundle from zip bytes. It never writes anything to disk.
func Read(raw []byte) (*Bundle, error) {
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return nil, errors.New("that isn't a mead bundle: it isn't a zip file")
	}
	if len(zr.File) > maxEntries {
		return nil, errors.New("that isn't a mead bundle: it holds too many files")
	}
	files := map[string][]byte{}
	for _, f := range zr.File {
		switch f.Name {
		case FileManifest, FileBrewfile, FileData:
		default:
			// Anything else is ignored and never extracted, so a name such as
			// ../x can't reach the disk.
			continue
		}
		if f.UncompressedSize64 > maxFileSize {
			return nil, fmt.Errorf("that isn't a mead bundle: %s is too large", f.Name)
		}
		rc, err := f.Open()
		if err != nil {
			return nil, fmt.Errorf("the bundle is damaged: %s can't be read", f.Name)
		}
		body, err := io.ReadAll(io.LimitReader(rc, maxFileSize+1))
		rc.Close()
		if err != nil {
			return nil, fmt.Errorf("the bundle is damaged: %s can't be read", f.Name)
		}
		if len(body) > maxFileSize {
			return nil, fmt.Errorf("that isn't a mead bundle: %s is too large", f.Name)
		}
		files[f.Name] = body
	}
	mraw, ok := files[FileManifest]
	if !ok {
		return nil, errors.New("that isn't a mead bundle: manifest.json is missing")
	}
	var b Bundle
	if err := json.Unmarshal(mraw, &b.Manifest); err != nil {
		return nil, errors.New("the bundle is damaged: manifest.json can't be read")
	}
	if b.Manifest.App != "mead" || b.Manifest.Format < 1 {
		return nil, errors.New("that isn't a mead bundle")
	}
	if b.Manifest.Format > Format {
		return nil, ErrNewer
	}
	braw, ok := files[FileBrewfile]
	if !ok {
		return nil, errors.New("the bundle is incomplete: its Brewfile is missing")
	}
	b.Brewfile = string(braw)
	if err := CheckBrewfile(b.Brewfile); err != nil {
		return nil, err
	}
	if b.Manifest.HasData {
		draw, ok := files[FileData]
		if !ok {
			return nil, errors.New("the bundle is incomplete: mead-data.json is missing")
		}
		if err := json.Unmarshal(draw, &b.Data); err != nil {
			return nil, errors.New("the bundle is damaged: mead-data.json can't be read")
		}
		b.Data = b.Data.normal()
		if err := b.Data.check(); err != nil {
			return nil, err
		}
	}
	return &b, nil
}

// check refuses keys and names that no package could have, since the data
// comes from a file mead didn't make.
func (d Data) check() error {
	keys := make([]string, 0, len(d.Favorites)+len(d.Tags)+len(d.Notes)+len(d.Held))
	keys = append(keys, d.Favorites...)
	for k := range d.Tags {
		keys = append(keys, k)
	}
	for k := range d.Notes {
		keys = append(keys, k)
	}
	for k := range d.Held {
		keys = append(keys, k)
	}
	for _, k := range keys {
		if !validKey(k) {
			return fmt.Errorf("the bundle is damaged: %q isn't a package", k)
		}
	}
	for _, p := range d.Pins {
		if !validName(p.Name) {
			return fmt.Errorf("the bundle is damaged: %q isn't a package", p.Name)
		}
	}
	for _, s := range d.Services {
		if !validName(s) {
			return fmt.Errorf("the bundle is damaged: %q isn't a service", s)
		}
	}
	if d.Settings.CoolOffDays < 0 || d.Settings.CoolOffDays > 90 {
		return errors.New("the bundle is damaged: the wait for new versions is out of range")
	}
	return nil
}

func validKey(k string) bool {
	kind, name, ok := strings.Cut(k, ":")
	return ok && (kind == "formula" || kind == "cask") && validName(name)
}
