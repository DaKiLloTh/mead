// Package runningapps finds which apps of some casks are open right now, and
// asks them to quit.
//
// Finding them only reads the list of processes. Quitting is a polite request,
// the same one choosing Quit from an app's menu sends: an app with unsaved work
// shows its own save dialog, and nothing is ever killed. Both go through an
// interface, so tests and dry run never touch a real app.
package runningapps

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"mead/internal/brew"
	"mead/internal/dryrun"
	"mead/internal/system"
)

// FakeEnv lists extra process paths, separated by colons, to count as running.
// Only the server build and go test read it (see dryrun.Honoured), so a test
// can have an app "open" without opening one.
const FakeEnv = "MEAD_FAKE_PROCESSES"

// App is an open app of a cask.
type App struct {
	Cask string `json:"cask"`
	// Name is what the app is called, from its file name.
	Name string `json:"name"`
	// Path is the app's bundle.
	Path     string `json:"path"`
	BundleID string `json:"bundleId"`
}

// Lister lists the executables of the processes running now.
type Lister interface {
	Executables(ctx context.Context) ([]string, error)
}

// Quitter asks an app to quit.
type Quitter interface {
	Quit(ctx context.Context, app App) error
}

// PS lists processes with ps, which only reads.
type PS struct{}

// Executables are the full paths of the running processes' programs.
func (PS) Executables(ctx context.Context) ([]string, error) {
	out, err := system.RunCmd(ctx, "ps", "-axww", "-o", "comm=")
	if err != nil {
		return nil, err
	}
	paths := parseComm(out)
	if dryrun.Honoured() {
		paths = append(paths, fakeProcesses(os.Getenv(FakeEnv))...)
	}
	return paths, nil
}

func parseComm(out string) []string {
	var paths []string
	for line := range strings.SplitSeq(out, "\n") {
		if line = strings.TrimSpace(line); strings.HasPrefix(line, "/") {
			paths = append(paths, line)
		}
	}
	return paths
}

func fakeProcesses(env string) []string {
	var paths []string
	for p := range strings.SplitSeq(env, ":") {
		if p = strings.TrimSpace(p); p != "" {
			paths = append(paths, p)
		}
	}
	return paths
}

// Finder works out which apps of casks are open.
type Finder struct {
	// Procs lists the running processes. Nil uses ps.
	Procs Lister
	// Dirs are where casks put their apps, besides /Applications and ~/Applications.
	Dirs []string
	// BundleID reads an app's bundle identifier. Nil reads its Info.plist.
	BundleID func(ctx context.Context, appPath string) string
}

func (f Finder) dirs() []string {
	dirs := []string{"/Applications"}
	if home, err := os.UserHomeDir(); err == nil {
		dirs = append(dirs, filepath.Join(home, "Applications"))
	}
	for _, d := range f.Dirs {
		if d != "" {
			dirs = append(dirs, d)
		}
	}
	return dirs
}

// Find reports which apps of the casks are running. A cask with no app, or
// whose app isn't open, isn't in the answer.
func (f Finder) Find(ctx context.Context, casks []brew.BrewPackage) ([]App, error) {
	procs := f.Procs
	if procs == nil {
		procs = PS{}
	}
	running, err := procs.Executables(ctx)
	if err != nil {
		return nil, err
	}
	lower := make([]string, len(running))
	for i, p := range running {
		lower[i] = strings.ToLower(p)
	}
	apps := []App{}
	seen := map[string]bool{}
	for _, c := range casks {
		if isMeadCask(c) {
			continue
		}
		for _, appPath := range c.AppPaths {
			file := filepath.Base(appPath)
			if !strings.HasSuffix(file, ".app") {
				continue
			}
			for _, dir := range f.dirs() {
				bundle := filepath.Join(dir, file)
				if seen[bundle] || IsSelf(App{Path: bundle}) || !isOpen(lower, bundle) {
					continue
				}
				seen[bundle] = true
				apps = append(apps, App{Cask: c.Name, Name: strings.TrimSuffix(file, ".app"), Path: bundle, BundleID: f.bundleID(ctx, c, bundle)})
			}
		}
	}
	return apps, nil
}

func (f Finder) bundleID(ctx context.Context, c brew.BrewPackage, path string) string {
	read := f.BundleID
	if read == nil {
		read = brew.ReadInstalledBundleID
	}
	if id := read(ctx, path); id != "" {
		return id
	}
	if len(c.QuitBundleIDs) > 0 {
		return c.QuitBundleIDs[0]
	}
	return ""
}

// isOpen says whether a process runs from inside the app bundle.
func isOpen(lowerProcs []string, bundle string) bool {
	prefix := strings.ToLower(bundle) + "/contents/"
	for _, p := range lowerProcs {
		if strings.HasPrefix(p, prefix) {
			return true
		}
	}
	return false
}

// ownExecutable is how mead finds out where it runs from. Tests replace it.
var ownExecutable = os.Executable

// isMeadCask says whether a cask is mead itself. mead never lists or quits
// itself: its own upgrade already relaunches it (RestartApp).
func isMeadCask(c brew.BrewPackage) bool {
	return c.Name == "mead" || c.FullName == "mead" || strings.HasSuffix(c.FullName, "/mead")
}

// IsSelf says whether an app is the running mead, by its bundle path.
func IsSelf(app App) bool {
	exe, err := ownExecutable()
	if err != nil {
		return false
	}
	if i := strings.Index(exe, ".app/"); i >= 0 {
		return strings.EqualFold(app.Path, exe[:i+4])
	}
	return false
}

// Ask is a Quitter wrapper that asks nothing in dry run, and says so instead.
type Ask struct{ Real Quitter }

// Quit asks the app to quit, unless dry run is on.
func (a Ask) Quit(ctx context.Context, app App) error {
	if IsSelf(app) || app.Cask == "mead" {
		return nil
	}
	if dryrun.Skip("ask " + app.Name + " to quit") {
		return nil
	}
	real := a.Real
	if real == nil {
		real = systemQuitter{}
	}
	return real.Quit(ctx, app)
}

// QuitResult is what asking some apps to quit led to.
type QuitResult struct {
	// Asked are the apps that were open and were asked to quit.
	Asked []App `json:"asked"`
	// StillOpen are the ones still open after waiting, such as an app showing a
	// save dialog.
	StillOpen []App `json:"stillOpen"`
}

// Without is apps minus the ones in gone, matched by bundle path.
func Without(apps, gone []App) []App {
	out := []App{}
	for _, a := range apps {
		if !slices.ContainsFunc(gone, func(g App) bool { return g.Path == a.Path }) {
			out = append(out, a)
		}
	}
	return out
}

// Still is the apps of asked that are in stillOpen, matched by bundle path.
func Still(asked, open []App) []App {
	out := []App{}
	for _, a := range asked {
		if slices.ContainsFunc(open, func(o App) bool { return o.Path == a.Path }) {
			out = append(out, a)
		}
	}
	return out
}
