package brew

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

// Kinds of problem CheckCasks finds. The first three stop the cask working,
// the last only says the app on disk isn't the version Homebrew recorded,
// which is normal for an app that updates itself.
const (
	// CaskMissingApp is a cask whose app is gone, usually dragged to the Trash.
	CaskMissingApp = "missing-app"
	// CaskMissingPkg is a cask whose installer package left no receipt.
	CaskMissingPkg = "missing-pkg"
	// CaskRenamed is a cask whose app is gone from its old name but is there
	// under a new one with the same bundle identifier: the app updated itself
	// and changed its name. The Caskroom record is behind, which is harmless.
	CaskRenamed = "renamed"
	// CaskIncomplete is a Caskroom folder with no installed version in it,
	// the leftover of an update or install that stopped part way.
	CaskIncomplete = "incomplete"
	// CaskVersionDiffers is an app on disk at another version than the one
	// Homebrew installed.
	CaskVersionDiffers = "version-differs"
)

// CaskIssue is one installed cask that doesn't match what is on disk.
type CaskIssue struct {
	Name string `json:"name"`
	Kind string `json:"kind"`
	// Version is the version folder Homebrew keeps for it.
	Version string `json:"version"`
	// Missing is what isn't there: app paths, or package IDs.
	Missing []string `json:"missing"`
	// Folder is where the first missing app was expected, for "not found in".
	Folder string `json:"folder"`
	// RenamedTo is the app that took its place, for CaskRenamed. OnDisk is its version.
	RenamedTo string `json:"renamedTo,omitempty"`
	// OnDisk and Expected are the two versions, for CaskVersionDiffers.
	OnDisk   string `json:"onDisk,omitempty"`
	Expected string `json:"expected,omitempty"`
	// CaskVersion is the version Homebrew's cask is at now, for CaskRenamed,
	// and CaskMatches says it is the version on disk: the cask has caught up
	// with the app. Both are empty when it couldn't be read.
	CaskVersion string `json:"caskVersion,omitempty"`
	CaskMatches bool   `json:"caskMatches"`
	// CanRemoveEntry is true, for CaskRenamed, when the cask's Caskroom folder
	// holds only Homebrew's record (.metadata and symlinks), so removing it
	// loses nothing. EntryBlocker is otherwise the file that says why not.
	CanRemoveEntry bool   `json:"canRemoveEntry"`
	EntryBlocker   string `json:"entryBlocker,omitempty"`
	// UninstallSteps are what the cask's own uninstall stanza would do,
	// such as "launchctl: com.x.helper". Removing the entry runs them, so
	// they're shown before it is forced.
	UninstallSteps []string `json:"uninstallSteps"`
	// Skipped is set when the person chose to ignore it, such as an app on a
	// drive that isn't plugged in.
	Skipped bool `json:"skipped"`
}

// CaskCheck is the result of looking at every installed cask.
type CaskCheck struct {
	Checked int         `json:"checked"`
	Issues  []CaskIssue `json:"issues"`
}

// Broken counts the issues that stop a cask working and weren't skipped.
func (c CaskCheck) Broken() int {
	n := 0
	for _, i := range c.Issues {
		if !i.Skipped && i.Kind != CaskVersionDiffers && i.Kind != CaskRenamed {
			n++
		}
	}
	return n
}

// CaskCheckOptions are the parts of CheckCaskroom that tests replace.
type CaskCheckOptions struct {
	// AppDir is the folder apps go in when the receipt doesn't say. Empty is /Applications.
	AppDir string
	// ReceiptsDir is where macOS keeps installer package receipts.
	ReceiptsDir string
	// ReadBundleID reads an app's CFBundleIdentifier. It must not run the app.
	ReadBundleID func(appPath string) string
	// AppDirs are the folders searched for an app that took a missing one's
	// place. Empty is the app folder and /Applications.
	AppDirs []string
	// ReadVersion reads an app's own version. It must not run the app.
	ReadVersion func(appPath string) string
	// ReadCaskVersion reads the version Homebrew's cask is at now. It is called
	// only for a renamed cask, and must not install or update anything.
	ReadCaskVersion func(name string) string
	// SelfUpdates names the casks that update themselves, whose app is
	// expected to be newer than Homebrew's record. Called at most once, and
	// only when an app's version differs.
	SelfUpdates func() map[string]bool
	// Skipped names casks the person chose to ignore.
	Skipped map[string]bool

	finder *appFinder
}

// appFinder finds an app by bundle identifier. It reads each app's
// Info.plist once, and only when a missing app made it necessary.
type appFinder struct {
	opt   CaskCheckOptions
	byID  map[string]string
	built bool
}

func (f *appFinder) find(ids []string) string {
	if f.opt.ReadBundleID == nil || len(ids) == 0 {
		return ""
	}
	if !f.built {
		f.built = true
		f.byID = map[string]string{}
		dirs := f.opt.AppDirs
		if len(dirs) == 0 {
			dirs = []string{"/Applications"}
			if f.opt.AppDir != "" {
				dirs = append([]string{f.opt.AppDir}, dirs...)
			}
		}
		for _, dir := range dirs {
			entries, _ := os.ReadDir(dir)
			for _, e := range entries {
				if !strings.HasSuffix(e.Name(), ".app") {
					continue
				}
				path := filepath.Join(dir, e.Name())
				if id := f.opt.ReadBundleID(path); id != "" && f.byID[id] == "" {
					f.byID[id] = path
				}
			}
		}
	}
	for _, id := range ids {
		if p := f.byID[id]; p != "" {
			return p
		}
	}
	return ""
}

// CaskroomPath is Homebrew's Caskroom folder.
func CaskroomPath(ctx context.Context) (string, error) {
	_, _, caskroom, err := cellarAndCaskroomPaths(ctx)
	return caskroom, err
}

// CheckCasks looks at every installed cask's Caskroom record and what is on
// disk. It only reads files and Info.plist files, and never opens an app.
// appDir is the custom app folder from Settings, or "".
func CheckCasks(ctx context.Context, appDir string, skipped []string) (CaskCheck, error) {
	caskroom, err := CaskroomPath(ctx)
	if err != nil {
		return CaskCheck{}, err
	}
	return CheckCaskroom(caskroom, DefaultCaskCheckOptions(ctx, appDir, skipped)), nil
}

// DefaultCaskCheckOptions are the options for this Mac.
func DefaultCaskCheckOptions(ctx context.Context, appDir string, skipped []string) CaskCheckOptions {
	skip := map[string]bool{}
	for _, s := range skipped {
		skip[s] = true
	}
	return CaskCheckOptions{
		AppDir:       appDir,
		ReceiptsDir:  "/var/db/receipts",
		ReadVersion:  func(p string) string { return ReadInstalledAppVersion(ctx, p) },
		ReadBundleID: func(p string) string { return ReadInstalledBundleID(ctx, p) },
		ReadCaskVersion: func(name string) string {
			p, err := GetInfo(ctx, name, true)
			if err != nil || p == nil {
				return ""
			}
			return p.Version
		},
		SelfUpdates: func() map[string]bool { return selfUpdatingCasks(ctx) },
		Skipped:     skip,
	}
}

var (
	selfUpdatesMu   sync.Mutex
	selfUpdatesSet  map[string]bool
	selfUpdatesTime time.Time
)

// selfUpdatingCasks names the installed casks that update themselves. Reading
// them takes a brew call, and the Dashboard checks often, so the answer is
// kept for a few minutes.
func selfUpdatingCasks(ctx context.Context) map[string]bool {
	selfUpdatesMu.Lock()
	defer selfUpdatesMu.Unlock()
	if selfUpdatesSet != nil && time.Since(selfUpdatesTime) < 5*time.Minute {
		return selfUpdatesSet
	}
	set := map[string]bool{}
	pkgs, err := ListInstalled(ctx)
	if err != nil {
		return set
	}
	for _, p := range pkgs {
		if p.IsCask && p.AutoUpdates {
			set[p.Name] = true
		}
	}
	selfUpdatesSet, selfUpdatesTime = set, time.Now()
	return set
}

// CheckCaskroom is CheckCasks for a Caskroom folder.
func CheckCaskroom(caskroom string, opt CaskCheckOptions) CaskCheck {
	out := CaskCheck{Issues: []CaskIssue{}}
	entries, err := os.ReadDir(caskroom)
	if err != nil {
		return out
	}
	var selfUpdates map[string]bool
	opt.finder = &appFinder{opt: opt}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") || !isDir(filepath.Join(caskroom, e.Name())) {
			continue
		}
		out.Checked++
		name := e.Name()
		issue := checkCask(name, filepath.Join(caskroom, name), opt)
		if issue == nil {
			continue
		}
		if issue.Kind == CaskVersionDiffers {
			if selfUpdates == nil {
				selfUpdates = map[string]bool{}
				if opt.SelfUpdates != nil {
					selfUpdates = opt.SelfUpdates()
				}
			}
			if selfUpdates[name] {
				continue
			}
		}
		issue.Skipped = opt.Skipped[name]
		out.Issues = append(out.Issues, *issue)
	}
	sort.Slice(out.Issues, func(i, j int) bool { return out.Issues[i].Name < out.Issues[j].Name })
	return out
}

func isDir(p string) bool {
	info, err := os.Stat(p)
	return err == nil && info.IsDir()
}

// caskReceipt is the part of Caskroom/<name>/.metadata/INSTALL_RECEIPT.json
// that says what the cask put on the Mac.
type caskReceipt struct {
	Source struct {
		Version            string `json:"version"`
		BundleShortVersion string `json:"bundle_short_version"`
	} `json:"source"`
	UninstallArtifacts []map[string]json.RawMessage `json:"uninstall_artifacts"`
}

func readCaskReceipt(dir string) (*caskReceipt, bool) {
	data, err := os.ReadFile(filepath.Join(dir, ".metadata", "INSTALL_RECEIPT.json"))
	if err != nil {
		return nil, false
	}
	var r caskReceipt
	if json.Unmarshal(data, &r) != nil {
		return nil, false
	}
	return &r, true
}

// receiptAppDir reads the app folder Homebrew used for this cask.
func receiptAppDir(dir string) string {
	data, err := os.ReadFile(filepath.Join(dir, ".metadata", "config.json"))
	if err != nil {
		return ""
	}
	var c struct {
		Default  struct{ Appdir string } `json:"default"`
		Explicit struct{ Appdir string } `json:"explicit"`
	}
	if json.Unmarshal(data, &c) != nil {
		return ""
	}
	if c.Explicit.Appdir != "" {
		return c.Explicit.Appdir
	}
	return c.Default.Appdir
}

// stringsOf reads a JSON value that is a string, or a list holding strings
// and objects with a "target". Anything else is skipped.
func stringsOf(raw json.RawMessage) []string {
	var one string
	if json.Unmarshal(raw, &one) == nil {
		return []string{one}
	}
	var list []json.RawMessage
	if json.Unmarshal(raw, &list) != nil {
		return nil
	}
	var out []string
	for _, item := range list {
		var s string
		if json.Unmarshal(item, &s) == nil {
			out = append(out, s)
			continue
		}
		var obj struct{ Target string }
		if json.Unmarshal(item, &obj) == nil && obj.Target != "" {
			out = append(out, obj.Target)
		}
	}
	return out
}

// newestVersionDir picks the version folder most recently written, which is
// the one an update was working on.
func newestVersionDir(dir string) (name string, count int) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return "", 0
	}
	var newest int64 = -1
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") || !e.IsDir() {
			continue
		}
		count++
		info, err := e.Info()
		if err != nil {
			continue
		}
		if t := info.ModTime().UnixNano(); t > newest || (t == newest && e.Name() > name) {
			newest, name = t, e.Name()
		}
	}
	return name, count
}

// hasContent says whether a version folder holds anything besides hidden files.
func hasContent(dir string) bool {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	for _, e := range entries {
		if !strings.HasPrefix(e.Name(), ".") {
			return true
		}
	}
	return false
}

func checkCask(name, dir string, opt CaskCheckOptions) *CaskIssue {
	version, _ := newestVersionDir(dir)
	receipt, haveReceipt := readCaskReceipt(dir)
	issue := &CaskIssue{Name: name, Version: version, Missing: []string{}, UninstallSteps: []string{}}
	if haveReceipt {
		issue.UninstallSteps = uninstallSteps(receipt)
	}
	if version == "" {
		issue.Kind = CaskIncomplete
		return issue
	}
	versionDir := filepath.Join(dir, version)
	var apps, pkgIDs []string
	if haveReceipt {
		for _, art := range receipt.UninstallArtifacts {
			if raw, ok := art["app"]; ok {
				apps = append(apps, stringsOf(raw)...)
			}
			if raw, ok := art["uninstall"]; ok {
				var stanzas []map[string]json.RawMessage
				if json.Unmarshal(raw, &stanzas) == nil {
					for _, st := range stanzas {
						pkgIDs = append(pkgIDs, stringsOf(st["pkgutil"])...)
					}
				}
			}
		}
	}
	// A folder with nothing in it is what an install or update leaves when it
	// stops part way. A single one with a receipt is checked below instead.
	if _, many := newestVersionDir(dir); !hasContent(versionDir) && (!haveReceipt || many > 1) {
		issue.Kind = CaskIncomplete
		return issue
	}

	appDir := opt.AppDir
	if d := receiptAppDir(dir); d != "" {
		appDir = d
	}
	if appDir == "" {
		appDir = "/Applications"
	}
	var present []string
	for _, app := range apps {
		path := filepath.Join(appDir, filepath.Base(app))
		// Homebrew leaves a link in the version folder to where the app went,
		// which also covers an app that was moved with a target name.
		if target, err := os.Readlink(filepath.Join(versionDir, filepath.Base(app))); err == nil && filepath.IsAbs(target) {
			path = target
		}
		if _, err := os.Stat(path); err != nil {
			issue.Missing = append(issue.Missing, path)
			if issue.Folder == "" {
				issue.Folder = filepath.Dir(path)
			}
			continue
		}
		present = append(present, path)
	}
	if len(issue.Missing) > 0 {
		// An app that updated itself and changed its name leaves the old one
		// gone. The ids the cask quits at uninstall are its own.
		if opt.finder != nil && len(present) == 0 {
			if found := opt.finder.find(quitIDs(receipt, haveReceipt)); found != "" {
				issue.Kind = CaskRenamed
				issue.RenamedTo = found
				if opt.ReadVersion != nil {
					issue.OnDisk = opt.ReadVersion(found)
				}
				if opt.ReadCaskVersion != nil {
					issue.CaskVersion = opt.ReadCaskVersion(name)
					issue.CaskMatches = issue.CaskVersion != "" && issue.OnDisk != "" &&
						sameVersion(issue.OnDisk, issue.CaskVersion, false)
				}
				issue.EntryBlocker, _ = CaskEntryBlocker(filepath.Dir(dir), name)
				issue.CanRemoveEntry = issue.EntryBlocker == ""
				return issue
			}
		}
		issue.Kind = CaskMissingApp
		return issue
	}

	var plain []string
	for _, id := range pkgIDs {
		if id != "" && !strings.ContainsAny(id, "*?[/") {
			plain = append(plain, id)
		}
	}
	if len(plain) > 0 && opt.ReceiptsDir != "" {
		var gone []string
		for _, id := range plain {
			if _, err := os.Stat(filepath.Join(opt.ReceiptsDir, id+".plist")); err != nil {
				gone = append(gone, id)
			}
		}
		// One package of several can be gone for good reasons, so only
		// say so when none of them left a receipt.
		if len(gone) == len(plain) {
			issue.Kind = CaskMissingPkg
			issue.Missing = gone
			return issue
		}
	}

	if opt.ReadVersion != nil && len(present) > 0 && version != "latest" {
		onDisk := opt.ReadVersion(present[0])
		want, strict := receiptVersion(receipt, haveReceipt, version)
		if onDisk != "" && want != "" && !sameVersion(onDisk, want, strict) {
			issue.Kind = CaskVersionDiffers
			issue.OnDisk, issue.Expected = onDisk, want
			return issue
		}
	}
	return nil
}

// receiptVersion is the version the app should report. Homebrew records the
// app's own version when it installs, which is exact. Without that the
// folder's name has to do, and is compared loosely.
func receiptVersion(r *caskReceipt, have bool, folder string) (version string, strict bool) {
	if have && r.Source.BundleShortVersion != "" {
		return r.Source.BundleShortVersion, true
	}
	return folder, false
}

func sameVersion(onDisk, want string, strict bool) bool {
	norm := func(s string) string { return strings.TrimPrefix(strings.TrimSpace(s), "v") }
	a, b := norm(onDisk), norm(want)
	if a == b {
		return true
	}
	if strict {
		return false
	}
	// A folder version such as "5.8.1,2349" or "2024.1" is the cask's own
	// scheme, so accept any reading that contains the other.
	for _, part := range strings.FieldsFunc(b, func(r rune) bool { return r == ',' || r == '_' || r == '-' }) {
		if part == a || strings.HasPrefix(a, part+".") || strings.HasPrefix(part, a+".") {
			return true
		}
	}
	return strings.Contains(b, a) || strings.Contains(a, b)
}

// quitIDs are the bundle identifiers the cask's uninstall stanza quits.
func quitIDs(r *caskReceipt, have bool) []string {
	if !have {
		return nil
	}
	var ids []string
	for _, art := range r.UninstallArtifacts {
		var stanzas []map[string]json.RawMessage
		if raw, ok := art["uninstall"]; ok && json.Unmarshal(raw, &stanzas) == nil {
			for _, st := range stanzas {
				ids = append(ids, stringsOf(st["quit"])...)
			}
		}
	}
	return ids
}

// uninstallSteps lists what a cask's uninstall stanza does, from its receipt.
func uninstallSteps(r *caskReceipt) []string {
	steps := []string{}
	for _, art := range r.UninstallArtifacts {
		raw, ok := art["uninstall"]
		if !ok {
			continue
		}
		var stanzas []map[string]json.RawMessage
		if json.Unmarshal(raw, &stanzas) != nil {
			continue
		}
		for _, st := range stanzas {
			keys := make([]string, 0, len(st))
			for k := range st {
				keys = append(keys, k)
			}
			sort.Strings(keys)
			for _, k := range keys {
				vals := stringsOf(st[k])
				if len(vals) == 0 {
					vals = []string{compact(st[k])}
				}
				steps = append(steps, fmt.Sprintf("%s: %s", k, strings.Join(vals, ", ")))
			}
		}
	}
	return steps
}

func compact(raw json.RawMessage) string {
	s := strings.Join(strings.Fields(string(raw)), " ")
	if len(s) > 120 {
		s = s[:120] + "..."
	}
	return s
}
