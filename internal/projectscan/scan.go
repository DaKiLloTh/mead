// Package projectscan reads the well-known manifest files of a project folder
// and works out which command-line tools it needs, so mead can offer to
// install the ones this Mac is missing.
//
// It reads only a short list of file names, at the top of the folder and one
// folder down. It never opens a file that looks like it holds secrets (.env
// files, keys, .npmrc), a file over a size cap, a link, or anything outside
// the folder. It reports exactly which files it read and which it left alone.
// Nothing from a file is passed on as text: only tool names it recognises and
// version numbers, so a hostile README can't speak to an assistant through it.
package projectscan

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// Limits on what a scan reads.
const (
	// MaxFileBytes is the biggest file it opens.
	MaxFileBytes = 256 * 1024
	// MaxTotalBytes is the most it reads in all.
	MaxTotalBytes = 2 * 1024 * 1024
	// MaxFiles is how many files it reads.
	MaxFiles = 60
	// MaxDirs is how many folders one level down it looks in.
	MaxDirs = 40
	// maxSkipped is how many files it names as left alone.
	maxSkipped = 30
)

// Reasons a file was left alone.
const (
	ReasonSecret   = "secret"
	ReasonTooLarge = "tooLarge"
	ReasonNotFile  = "notFile"
	ReasonLimit    = "limit"
)

// FileRead is a file the scan opened.
type FileRead struct {
	// Path is relative to the project folder.
	Path  string `json:"path"`
	Bytes int64  `json:"bytes"`
}

// Skipped is a file the scan saw and left alone.
type Skipped struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
}

// Requirement is one thing a file says the project needs.
type Requirement struct {
	Tool string `json:"tool"`
	// Version is what the file asks for, cleaned: "22", ">=20", "3.12.1". Blank for any.
	Version string `json:"version,omitempty"`
	// File is relative to the project folder.
	File string `json:"file"`
	// Detail says where in the file, such as "engines.node".
	Detail string `json:"detail,omitempty"`
	// Formula is set when the file names a Homebrew formula itself (a Brewfile or a README).
	Formula string `json:"formula,omitempty"`
}

// Result is what the files said.
type Result struct {
	// Name is the folder's name.
	Name         string        `json:"name"`
	Path         string        `json:"path"`
	Files        []FileRead    `json:"files"`
	Skipped      []Skipped     `json:"skipped"`
	Requirements []Requirement `json:"requirements"`
	// HasBrewfile says the folder has its own Brewfile.
	HasBrewfile bool `json:"hasBrewfile"`
	// HasDocker says there is a Dockerfile or a compose file.
	HasDocker bool `json:"hasDocker"`
	// Casks and Foreign are names a Brewfile or README listed that mead leaves out:
	// apps, and packages from another tap.
	Casks   []string `json:"casks"`
	Foreign []string `json:"foreign"`
	// Truncated is true when a limit stopped the scan from reading everything.
	Truncated bool `json:"truncated"`
}

// skipDirs are folders that hold other people's code, not the project's own manifests.
var skipDirs = map[string]bool{
	"node_modules": true, "vendor": true, "target": true, "dist": true, "build": true,
	"venv": true, "env": true, "__pycache__": true, "Pods": true, "bower_components": true,
	"third_party": true, "site-packages": true, "out": true, "coverage": true,
}

// isSecretName says a file name looks like it holds credentials. These are
// never opened.
func isSecretName(name string) bool {
	n := strings.ToLower(name)
	switch {
	case n == ".env" || strings.HasPrefix(n, ".env.") || strings.HasSuffix(n, ".env") || strings.HasPrefix(n, "env."):
		return true
	case n == ".npmrc" || n == ".netrc" || n == ".pypirc" || n == ".htpasswd" || n == ".git-credentials" || n == ".dockercfg":
		return true
	case strings.HasPrefix(n, "id_rsa") || strings.HasPrefix(n, "id_ed25519") || strings.HasPrefix(n, "id_ecdsa") || strings.HasPrefix(n, "id_dsa"):
		return true
	case strings.HasPrefix(n, "credentials") || strings.HasPrefix(n, "secret"):
		return true
	}
	for _, suffix := range []string{".pem", ".key", ".p12", ".pfx", ".keystore", ".jks", ".tfvars", ".secret", ".secrets", ".token", ".kdbx", ".gpg", ".asc", ".crt", ".cer"} {
		if strings.HasSuffix(n, suffix) {
			return true
		}
	}
	return false
}

// wanted says whether a file name is a manifest to read, and which kind.
func wanted(name string, top bool) (kind string, ok bool) {
	n := strings.ToLower(name)
	switch n {
	case "package.json", ".nvmrc", ".node-version", ".python-version", "pyproject.toml", "pipfile",
		"gemfile", ".ruby-version", "go.mod", "cargo.toml", "rust-toolchain", "rust-toolchain.toml",
		".tool-versions", "mise.toml", ".mise.toml", "dockerfile", "docker-compose.yml",
		"docker-compose.yaml", "compose.yml", "compose.yaml", "brewfile":
		return n, true
	case "makefile", "gnumakefile":
		return "makefile", true
	case "readme.md", "readme", "readme.markdown", "readme.txt":
		return "readme", top
	}
	if strings.HasPrefix(n, "requirements") && strings.HasSuffix(n, ".txt") {
		return "requirements", true
	}
	if strings.HasPrefix(n, "dockerfile.") {
		return "dockerfile", true
	}
	return "", false
}

// Scan reads the project folder at path. If path is a file, its folder is used.
func Scan(path string) (*Result, error) {
	path = filepath.Clean(path)
	if !filepath.IsAbs(path) {
		return nil, errors.New("give the full path of the project folder")
	}
	info, err := os.Stat(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, fmt.Errorf("%s doesn't exist", path)
		}
		return nil, err
	}
	if !info.IsDir() {
		path = filepath.Dir(path)
	}
	if path == "/" || path == filepath.VolumeName(path)+string(filepath.Separator) {
		return nil, errors.New("pick a project folder, not the whole disk")
	}
	r := &Result{Name: filepath.Base(path), Path: path, Files: []FileRead{}, Skipped: []Skipped{}, Requirements: []Requirement{}, Casks: []string{}, Foreign: []string{}}
	s := &scanner{root: path, res: r}
	s.dir("", true)
	// One level down, in a set order.
	entries, err := os.ReadDir(path)
	if err != nil {
		return nil, err
	}
	dirs := []string{}
	for _, e := range entries {
		name := e.Name()
		if !e.IsDir() || strings.HasPrefix(name, ".") || skipDirs[name] {
			continue
		}
		dirs = append(dirs, name)
	}
	sort.Strings(dirs)
	if len(dirs) > MaxDirs {
		dirs = dirs[:MaxDirs]
		r.Truncated = true
	}
	for _, d := range dirs {
		s.dir(d, false)
	}
	sort.SliceStable(r.Files, func(i, j int) bool { return r.Files[i].Path < r.Files[j].Path })
	return r, nil
}

type scanner struct {
	root  string
	res   *Result
	total int64
}

// dir reads the manifests in one folder (rel is "" for the project folder itself).
func (s *scanner) dir(rel string, top bool) {
	entries, err := os.ReadDir(filepath.Join(s.root, rel))
	if err != nil {
		return
	}
	for _, e := range entries {
		name := e.Name()
		relPath := filepath.ToSlash(filepath.Join(rel, name))
		if isSecretName(name) && !e.IsDir() {
			s.skip(relPath, ReasonSecret)
			continue
		}
		kind, ok := wanted(name, top)
		if !ok {
			continue
		}
		if e.IsDir() {
			continue
		}
		if !e.Type().IsRegular() {
			s.skip(relPath, ReasonNotFile)
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		switch {
		case info.Size() > MaxFileBytes:
			s.skip(relPath, ReasonTooLarge)
			continue
		case len(s.res.Files) >= MaxFiles || s.total+info.Size() > MaxTotalBytes:
			s.skip(relPath, ReasonLimit)
			s.res.Truncated = true
			continue
		}
		data, err := readCapped(filepath.Join(s.root, rel, name))
		if err != nil {
			continue
		}
		s.total += int64(len(data))
		s.res.Files = append(s.res.Files, FileRead{Path: relPath, Bytes: int64(len(data))})
		parse(s.res, kind, relPath, string(data))
	}
}

func (s *scanner) skip(path, reason string) {
	if len(s.res.Skipped) < maxSkipped {
		s.res.Skipped = append(s.res.Skipped, Skipped{Path: path, Reason: reason})
	}
}

// readCapped reads a file, never more than MaxFileBytes, and refuses a link.
func readCapped(path string) ([]byte, error) {
	f, err := os.OpenFile(path, os.O_RDONLY|noFollow, 0)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, MaxFileBytes+1))
	if err != nil {
		return nil, err
	}
	if len(data) > MaxFileBytes {
		return nil, errors.New("too large")
	}
	return data, nil
}
