// Package app is the Wails-bound orchestration/glue layer: the App struct
// and every method exposed to the frontend. It calls into the brew, store,
// jobs, and security packages to do the actual work.
package app

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"mead/internal/armmove"
	"mead/internal/brew"
	"mead/internal/cleanup"
	"mead/internal/cooloff"
	"mead/internal/discover"
	"mead/internal/dryrun"
	"mead/internal/envsync"
	"mead/internal/installpreview"
	"mead/internal/jobs"
	"mead/internal/platform"
	"mead/internal/projectscan"
	"mead/internal/releasenotes"
	"mead/internal/security"
	"mead/internal/setupcheck"
	"mead/internal/store"
	"mead/internal/system"
	"mead/internal/toolbar"
	"mead/internal/touchid"
	"mead/internal/trytool"
)

// gistURLRe matches a gist.github.com URL embedded in `brew gist-logs`
// output. The path segment is restricted to characters that actually
// appear in gist URLs (alphanumerics, hyphens, underscores, and slashes)
// so trailing punctuation from surrounding prose -- e.g. a period ending a
// sentence -- isn't swept into the match.
var gistURLRe = regexp.MustCompile(`https://gist\.github\.com/[A-Za-z0-9_/-]+`)

// App struct
type App struct {
	ctx   context.Context
	jobs  *jobs.Manager
	store *store.Store
	// cleanupSource is where CleanupSuggestions looks. Tests set it.
	cleanupSource func() cleanup.Source
	// discover downloads install analytics for Discover (see discover.go).
	discover *discover.Client

	// iconsMu guards icons, an in-memory cache of extracted cask app icons
	// keyed by cask name (see CaskIcon). Extraction shells out to plutil
	// and sips, so it's worth caching -- but only for the life of this
	// process: it's cheap enough to regenerate on next launch that
	// persisting it to disk isn't worth the complexity.
	iconsMu sync.Mutex
	icons   map[string]string

	menus   appMenus
	notify  *notifier
	menuBar *menuBar
	// background is true when mead was started for its menu bar item alone.
	background bool
	window     windowState
	preview    onlyLatest // the upgrade preview that's being worked out
	// installPreview is the install preview that's being worked out, and
	// previewer works it out (see installpreview.go).
	installPreview onlyLatest
	previewerOnce  sync.Once
	previewer      *installpreview.Previewer
	// intelMac reports whether this is an Intel Mac. Nil means ask the
	// platform; tests set it to stand in for hardware they aren't running on.
	intelMac func() bool
	// mac is the Mac mead runs on. Nil means ask the platform; tests set it to
	// stand in for hardware and macOS versions they aren't running on.
	mac func() platform.Mac
	// loadOutlook replaces brew.LoadOutlook in tests.
	loadOutlook func(ctx context.Context, m platform.Mac) (*brew.Outlook, error)
	// setupSource replaces where SetupCheck looks, in tests.
	setupSource func(setupcheck.Source) setupcheck.Source
	// armSource replaces where the move to Apple Silicon looks, in tests.
	armSource func(armmove.Source) armmove.Source
	// envSync replaces where the version managers are looked for, in tests.
	envSync  func(envsync.Inputs) envsync.Inputs
	holdOnce sync.Once
	holder   *cooloff.Holder
	// Replaced in tests: where release notes come from and how a package is looked up.
	releases *releasenotes.Client
	lookup   func(ctx context.Context, name string, isCask bool) (*brew.BrewPackage, error)
	// projectSrc replaces where project plans look at this Mac, in tests.
	projectSrc *projectscan.Source
	// chat is the chat with an AI assistant (see chat.go).
	chat chatState
	// ui is what assistants asked the window to show (see assistantui.go).
	ui uiState
	// runner stands in for the job manager in tests of the upgrade calls.
	runner jobRunner
	// try runs "Try it" commands (see trytool.go).
	// caskroom, caskCheckOptions and openTerminal replace what CheckCasks and
	// OpenCommandInTerminal use, in tests.
	caskroom         string
	caskCheckOptions func(*brew.CaskCheckOptions)
	openTerminal     func(line string) error
	services         func(context.Context) ([]brew.Service, error)
	// trustList replaces reading `brew trust --json=v1`, in tests.
	trustList func(context.Context) (brew.TrustList, error)

	try     *trytool.Runner
	tryOnce sync.Once

	// snapshots keeps dated Brewfile snapshots (see snapshots.go).
	snapshots snapshotState

	// token is the optional GitHub token (see githubtoken.go).
	token tokenState
	// diag is what the bug report text is made from (see diagnostics.go).
	diag diagState

	// running finds and quits the open apps of casks (see runningapps.go).
	running runningState
	// duplicates replaces the scan for duplicate installs, in tests.
	duplicates duplicateSource
}

// jobRunner is the part of the job manager the upgrade calls use.
type jobRunner interface {
	Fail(title, errMsg string) string
	StartTracked(title string, onDone func(success bool), args ...string) string
	StartSequence(title string, onDone func(success bool), cmds ...[]string) string
	StartUpgradeAll(title string, onDone func(success bool), cmds ...[]string) string
	StartTrackedNoted(title string, note func() []string, onDone func(success bool), args ...string) string
	StartUpgradeAllNoted(title string, note func() []string, onDone func(success bool), cmds ...[]string) string
}

// job is what runs the upgrade jobs: the job manager, unless a test replaced it.
func (a *App) job() jobRunner {
	if a.runner != nil {
		return a.runner
	}
	return a.jobs
}

// New creates a new App application struct. background starts it with only its
// menu bar item.
func New(background bool) *App {
	st, err := store.NewStore()
	if err != nil {
		// Fall back to an in-memory, unpersisted store rather than failing
		// startup over what's a nice-to-have (favorites/tags/history).
		st = store.NewInMemory()
	}
	a := &App{jobs: jobs.NewManager(), store: st, discover: discover.NewClient(), background: background, window: windowState{dockHidden: background}}
	a.jobs.OnDropped(a.recordDropped)
	a.jobs.SetBeforeChange(a.autoSnapshot)
	return a
}

// recordDropped leaves a note in History for a queued job that mead quit
// before it could run, so nobody wonders whether it happened.
func (a *App) recordDropped(title, reason string) {
	a.store.AppendHistory(store.HistoryEntry{
		Time: time.Now().Format(time.RFC3339), Action: "skipped", Name: title, Note: reason,
	})
}

// ServiceStartup is called by Wails when the app starts. The context is
// cancelled when mead quits, which stops any command still running.
func (a *App) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	a.ctx = ctx
	a.jobs.SetContext(ctx)
	if dryrun.Enabled() {
		log.Println("dry run is on: commands that change Homebrew, the App Store, services or this Mac are logged, not run")
	}
	a.useStubbedGitHub()
	a.loadGitHubToken()
	a.notify = newNotifier(ctx, a.openNotification)
	a.startMenuBar(ctx)
	a.startVulnWatch(ctx)
	a.startAssistantBridge(ctx)
	// Clicking the Dock icon, or opening mead again, when its window is closed.
	application.Get().Event.OnApplicationEvent(events.Mac.ApplicationShouldHandleReopen, func(*application.ApplicationEvent) { a.openMain("") })
	application.Get().Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(e *application.ApplicationEvent) {
		a.openLink(e.Context().URL())
	})
	if !a.background {
		a.openMain("")
	} else if !a.menuBar.isOn() {
		go a.openMain("") // with no menu bar item there'd be nothing to see
	}
	return nil
}

func (a *App) record(action, name string, isCask bool) func(success bool) {
	return func(success bool) {
		a.store.AppendHistory(store.HistoryEntry{
			Time:    time.Now().Format(time.RFC3339),
			Action:  action,
			Name:    name,
			IsCask:  isCask,
			Success: success,
		})
	}
}

// installedVersions reads the installed versions of formulae in one brew
// call. A variable so tests can fake Homebrew.
var installedVersions = brew.InstalledVersions

// versionsBefore is the installed versions of formulae before an upgrade, by
// name. It's empty if mead can't read them.
func (a *App) versionsBefore(names ...string) map[string]string {
	v, err := installedVersions(a.ctx, names)
	if err != nil {
		return map[string]string{}
	}
	return v
}

// versionBefore is one formula's installed version before an upgrade, or blank.
func (a *App) versionBefore(name string) string {
	return a.versionsBefore(name)[name]
}

// upgradeEntry is the History entry for upgrading a formula, with the version
// before and after so History can offer to undo it. If the version didn't
// change or mead can't tell, the entry carries no versions.
func upgradeEntry(name string, success bool, from, to string) store.HistoryEntry {
	entry := store.HistoryEntry{Time: time.Now().Format(time.RFC3339), Action: "upgrade", Name: name, Success: success}
	if success && from != "" && to != "" && to != from {
		entry.From, entry.To = from, to
	}
	return entry
}

// recordUpgrade is record for upgrading one formula.
func (a *App) recordUpgrade(name, from string) func(success bool) {
	return a.recordUpgrades(map[string]string{name: from}, name)
}

// recordUpgrades is record for upgrading the named formulae, which reads
// the versions now with one brew call. With no names it's for upgrading
// everything: it records the formulae whose version changed since before,
// which is every formula before holds.
func (a *App) recordUpgrades(before map[string]string, names ...string) func(success bool) {
	return func(success bool) {
		after, err := installedVersions(a.ctx, names)
		if err != nil {
			after = map[string]string{}
		}
		if len(names) == 0 {
			for _, name := range slices.Sorted(maps.Keys(after)) {
				if from := before[name]; from != "" && after[name] != from {
					a.store.AppendHistory(upgradeEntry(name, true, from, after[name]))
				}
			}
			return
		}
		for _, name := range names {
			a.store.AppendHistory(upgradeEntry(name, success, before[name], after[name]))
		}
	}
}

// ---- read-only queries ----

func (a *App) GetSystemInfo() (*brew.SystemInfo, error) {
	return readTimeout(a.ctx, readQuick, func(ctx context.Context) (*brew.SystemInfo, error) { return brew.GetSystemInfo(ctx) })
}

// Capabilities reports which OS-level features this platform actually
// supports (Gatekeeper, the Mac App Store, Time Machine, Touch ID), so the
// frontend can hide UI for features that have no meaning outside macOS
// instead of assuming they're always available. See internal/platform and
// docs/cross-platform-architecture.md.
func (a *App) Capabilities() platform.Capabilities {
	caps := platform.Current()
	caps.HasNativeToolbar = toolbar.Available
	caps.HasNativeMenus = toolbar.Available
	caps.HasSeparateWindows = toolbar.Available
	return caps
}

func (a *App) ListInstalled() ([]brew.BrewPackage, error) {
	return readTimeout(a.ctx, readNormal, func(ctx context.Context) ([]brew.BrewPackage, error) { return brew.ListInstalled(ctx) })
}

func (a *App) GetInfo(name string, isCask bool) (*brew.BrewPackage, error) {
	return readTimeout(a.ctx, readNormal, func(ctx context.Context) (*brew.BrewPackage, error) { return brew.GetInfo(ctx, name, isCask) })
}

func (a *App) Search(query string, desc bool) ([]brew.SearchResult, error) {
	return readTimeout(a.ctx, readNormal, func(ctx context.Context) ([]brew.SearchResult, error) { return brew.Search(ctx, query, desc) })
}

// Providers finds the formulae that provide a command.
func (a *App) Providers(command string) ([]brew.SearchResult, error) {
	return readTimeout(a.ctx, readQuick, func(ctx context.Context) ([]brew.SearchResult, error) { return brew.Providers(ctx, command) })
}

// Outdated is what brew says is outdated, with each package's wait (HeldDays)
// from Settings.
func (a *App) Outdated(greedy brew.Greedy) ([]brew.OutdatedPackage, error) {
	return readTimeout(a.ctx, readSlow, func(ctx context.Context) ([]brew.OutdatedPackage, error) { return a.outdatedHeld(ctx, greedy) })
}

func (a *App) Missing() ([]string, error) {
	return readTimeout(a.ctx, readQuick, func(ctx context.Context) ([]string, error) { return brew.Missing(ctx) })
}

func (a *App) Taps() ([]brew.Tap, error) {
	return readTimeout(a.ctx, readQuick, func(ctx context.Context) ([]brew.Tap, error) { return brew.Taps(ctx) })
}

func (a *App) Services() ([]brew.Service, error) {
	return readTimeout(a.ctx, readQuick, func(ctx context.Context) ([]brew.Service, error) { return brew.Services(ctx) })
}

func (a *App) Leaves() ([]string, error) {
	return readTimeout(a.ctx, readQuick, func(ctx context.Context) ([]string, error) { return brew.Leaves(ctx) })
}

func (a *App) Uses(name string) ([]string, error) {
	return readTimeout(a.ctx, readNormal, func(ctx context.Context) ([]string, error) { return brew.Uses(ctx, name) })
}

func (a *App) Deps(name string, isCask bool) (string, error) {
	return readTimeout(a.ctx, readQuick, func(ctx context.Context) (string, error) { return brew.Deps(ctx, name, isCask) })
}

// DepsGraph returns a structured node/edge dependency graph for a package,
// for the dependency graph visualization -- see brew.DepsGraph.
func (a *App) DepsGraph(name string, isCask bool) (*brew.DependencyGraph, error) {
	return readTimeout(a.ctx, readNormal, func(ctx context.Context) (*brew.DependencyGraph, error) { return brew.DepsGraph(ctx, name, isCask) })
}

// ExportDependencyGraphPNG saves a PNG snapshot of the dependency graph view
// (rendered client-side by the frontend's graph library, then handed here as
// a data URL) to a file the user picks via a native save dialog -- the same
// dialog-then-write pattern as ExportUserDataToFile/ExportBrewfileToFile.
// name is used only to suggest a filename. Returns the chosen path, or "" if
// the user cancelled.
func (a *App) ExportDependencyGraphPNG(name string, pngDataURL string) (string, error) {
	raw, err := decodeDataURLPNG(pngDataURL)
	if err != nil {
		return "", err
	}
	path, err := askSavePath("Export dependency graph", name+"-dependencies.png")
	if err != nil {
		return "", err
	}
	if path == "" {
		return "", nil // user cancelled
	}
	if dryrun.Skip("write " + path) {
		return path, nil
	}
	if err := os.WriteFile(path, raw, 0644); err != nil {
		return "", err
	}
	return path, nil
}

// decodeDataURLPNG decodes a "data:image/png;base64,...." data URL (what
// canvas.toDataURL()/cytoscape's cy.png() produce) into raw PNG bytes. The
// "data:...;base64," prefix is stripped if present so this also tolerates
// being handed bare base64.
func decodeDataURLPNG(dataURL string) ([]byte, error) {
	if idx := strings.Index(dataURL, ","); idx != -1 && strings.HasPrefix(dataURL, "data:") {
		dataURL = dataURL[idx+1:]
	}
	raw, err := base64.StdEncoding.DecodeString(dataURL)
	if err != nil {
		return nil, fmt.Errorf("decoding PNG data: %w", err)
	}
	return raw, nil
}

func (a *App) GetCacheInfo() (*brew.CacheInfo, error) {
	return readTimeout(a.ctx, readNormal, func(ctx context.Context) (*brew.CacheInfo, error) { return brew.GetCacheInfo(ctx) })
}

// LargestInstalledPackages reports the largest installed formulae and casks
// by on-disk size (top 20), so the user can see what's worth uninstalling to
// free up space.
func (a *App) LargestInstalledPackages() ([]brew.PackageSize, error) {
	return readTimeout(a.ctx, readNormal, func(ctx context.Context) ([]brew.PackageSize, error) { return brew.LargestInstalled(ctx, 20) })
}

func (a *App) Config() (string, error) {
	return readTimeout(a.ctx, readQuick, func(ctx context.Context) (string, error) { return brew.Config(ctx) })
}

// SystemLocale reports the current user's preferred locale (e.g.
// "en-US"), or "" if it can't be determined. The frontend calls this once
// at startup to seed i18next's initial language -- see system.SystemLocale
// for why this is more reliable here than the webview's navigator.language.
func (a *App) SystemLocale() string {
	return system.SystemLocale(a.ctx)
}

// ---- streaming (long-running) actions; each returns a job id, and the
// frontend subscribes to job:start / job:output / job:done events ----

// caskAppDirFlag returns the `--appdir=<dir>` flag for a configured cask
// install directory, or nil if none is configured (blank meaning "use
// brew's default"). Shared by caskFlagsFor (which always forces --cask
// alongside it) and buildCollectionInstallArgs (which appends it without
// --cask, since a collection install must not force every package to
// resolve as a cask) so the appdir-flag format is defined in exactly one
// place.
func caskAppDirFlag(caskAppDir string) []string {
	if caskAppDir == "" {
		return nil
	}
	return []string{"--appdir=" + caskAppDir}
}

// caskFlagsFor is the pure core of caskFlags: given a cask-appdir setting
// (blank meaning "use brew's default"), it returns the flags to append for
// a command that installs/reinstalls/upgrades a single cask -- forcing
// --cask (to disambiguate the name) plus --appdir if a custom directory is
// configured. Split out from caskFlags so it's directly unit testable
// without an *App/*Store.
func caskFlagsFor(caskAppDir string) []string {
	flags := []string{"--cask"}
	flags = append(flags, caskAppDirFlag(caskAppDir)...)
	return flags
}

// caskFlags returns the flags to append for a cask-touching command,
// including --appdir if the user has set a custom cask install directory in
// Settings.
func (a *App) caskFlags() []string {
	return caskFlagsFor(a.store.CaskAppDir())
}

func (a *App) Install(name string, isCask bool) string {
	return a.InstallWith(name, isCask, nil)
}

// CoreTapped reports whether homebrew/core's history is on this Mac, which
// installing an older version needs.
func (a *App) CoreTapped() (bool, error) {
	return brew.CoreTapped(a.ctx)
}

// TapCore fetches homebrew/core's history, about 1 GB.
func (a *App) TapCore() string {
	return a.jobs.Start("Download Homebrew's formula history", brew.CoreTapArgs...)
}

// UntapCore removes homebrew/core's history again. Nothing is uninstalled.
func (a *App) UntapCore() string {
	return a.jobs.Start("Remove Homebrew's formula history", brew.CoreUntapArgs...)
}

// InstallVersion builds an older version of a formula from source, as
// name@version in the user's own tap.
func (a *App) InstallVersion(name, version string) string {
	title := fmt.Sprintf("Install %s %s", name, version)
	args, err := brew.VersionInstallArgs(name, version)
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	return a.jobs.StartTracked(title, a.record("install", name+"@"+version, false), args...)
}

// buildUninstallArgsAndTitle builds the `brew uninstall ...` argument list
// and a human-readable job title for the given options. Shared by Uninstall
// and UninstallElevated, which run identically apart from how the resulting
// argv is executed (a plain subprocess vs. one wrapped in an administrator
// privileges prompt) -- pulled out so that shared shape is directly unit
// testable and can't drift between the two as either evolves.
func buildUninstallArgsAndTitle(name string, isCask bool, zap bool, force bool, elevated bool) (args []string, title string) {
	args = []string{"uninstall"}
	if isCask {
		args = append(args, "--cask")
		if zap {
			args = append(args, "--zap")
		}
	}
	if force {
		args = append(args, "--force")
	}
	args = append(args, name)

	// Build up the parenthetical suffix (if any) from whichever of these
	// apply, so an elevated zap+force uninstall reads as one clause --
	// "(all versions, and its data, with administrator privileges)" --
	// rather than two separate parentheticals bolted together.
	var clauses []string
	if force {
		clauses = append(clauses, "all versions")
	}
	if zap {
		clauses = append(clauses, "and its data")
	}
	if elevated {
		clauses = append(clauses, "with administrator privileges")
	}
	title = fmt.Sprintf("Uninstall %s", name)
	if len(clauses) > 0 {
		title += fmt.Sprintf(" (%s)", strings.Join(clauses, ", "))
	}
	return args, title
}

func (a *App) Uninstall(name string, isCask bool, zap bool, force bool) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Uninstall %s", name), err.Error())
	}
	args, title := buildUninstallArgsAndTitle(name, isCask, zap, force, false)
	var note func() []string
	if isCask {
		note = a.caskNote(name)
	}
	return a.jobs.StartTrackedNoted(title, note, a.record("uninstall", name, isCask), args...)
}

// UninstallElevated retries an uninstall that needs root to remove a path
// outside Homebrew's own prefix (a JDK cask's files under
// /Library/Java/JavaVirtualMachines, say), through
// jobs.Manager.StartElevatedUninstall: brew still runs as the normal user
// because Homebrew refuses to run as root, and only the blocking path is
// removed with a Touch ID or password prompt. The frontend offers it only as
// an explicit retry after a plain Uninstall failed with sudo's "a terminal is
// required" or "a password is required" error; mead never elevates on its own.
func (a *App) UninstallElevated(name string, isCask bool, zap bool, force bool) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Uninstall %s", name), err.Error())
	}
	args, title := buildUninstallArgsAndTitle(name, isCask, zap, force, true)
	return a.jobs.StartElevatedUninstall(title, a.record("uninstall", name, isCask), args)
}

func (a *App) Reinstall(name string, isCask bool) string {
	return a.ReinstallWith(name, isCask, nil)
}

// MigrateRenamed runs `brew migrate` on a package still installed under the
// name Homebrew has since renamed it from.
func (a *App) MigrateRenamed(oldName string, isCask bool) string {
	title := fmt.Sprintf("Move %s to its new name", oldName)
	args, err := brew.MigrateArgs(oldName, isCask)
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	return a.jobs.StartTracked(title, a.record("migrate", oldName, isCask), args...)
}

func (a *App) Upgrade(name string, isCask bool) string {
	if err := brew.ValidName(name); err != nil {
		return a.job().Fail(fmt.Sprintf("Upgrade %s", name), err.Error())
	}
	args := []string{"upgrade"}
	done := a.record("upgrade", name, isCask)
	var note func() []string
	if isCask {
		args = append(args, a.caskFlags()...)
		note = a.caskNote(name)
	} else {
		done = a.recordUpgrade(name, a.versionBefore(name))
	}
	args = append(args, name)
	return a.job().StartTrackedNoted(fmt.Sprintf("Upgrade %s", name), note, done, args...)
}

// UpgradeFormulae upgrades just the named formulae, in one go.
func (a *App) UpgradeFormulae(names []string) string {
	title := "Upgrade " + strings.Join(names, ", ")
	args, err := buildUpgradeFormulaeArgs(names)
	if err != nil {
		return a.job().Fail(title, err.Error())
	}
	return a.job().StartTracked(title, a.recordUpgrades(a.versionsBefore(names...), names...), args...)
}

// buildUpgradeFormulaeArgs refuses an empty list, which brew would take to
// mean everything.
func buildUpgradeFormulaeArgs(names []string) ([]string, error) {
	if len(names) == 0 {
		return nil, errors.New("no packages to upgrade")
	}
	for _, name := range names {
		if err := brew.ValidName(name); err != nil {
			return nil, err
		}
	}
	return append([]string{"upgrade", "--formula"}, names...), nil
}

const nothingToUpgrade = "Nothing to upgrade: everything outdated is snoozed, pinned or on hold"

// upgradeAllTitle names the Upgrade all job, saying which extra casks it takes.
func upgradeAllTitle(g brew.Greedy) string {
	switch {
	case g.AutoUpdates && g.Latest:
		return "Upgrade all packages (including auto-updating and latest casks)"
	case g.AutoUpdates:
		return "Upgrade all packages (including auto-updating casks)"
	case g.Latest:
		return "Upgrade all packages (including casks marked latest)"
	}
	return "Upgrade all packages"
}

// IncludeCasks returns the saved Updates switches.
func (a *App) IncludeCasks() brew.Greedy {
	autoUpdating, latest := a.store.IncludeCasks()
	return brew.Greedy{AutoUpdates: autoUpdating, Latest: latest}
}

// IntelNotice reports whether to tell the user that Homebrew is ending
// support for Intel Macs: this is an Intel Mac and they haven't closed the
// notice yet.
func (a *App) IntelNotice() bool {
	intel := a.intelMac
	if intel == nil {
		intel = platform.RunningOnIntelMac
	}
	return intel() && !a.store.IntelNoticeDismissed()
}

// DamagedStore is where mead moved its settings file, if it couldn't read it
// when it started, so the user can be told. It returns the path once and a
// blank after that.
func (a *App) DamagedStore() string {
	return a.store.TakeDamaged()
}

// MacOutlook is what Homebrew's support plans mean for this Mac: how its
// installed formulae are packaged, which ones may lose their bottles, and what
// changes on which date. Relevant is false, with no lists, on a Mac that needs
// no warning.
func (a *App) MacOutlook() (*brew.Outlook, error) {
	mac := platform.CurrentMac
	if a.mac != nil {
		mac = a.mac
	}
	load := brew.LoadOutlook
	if a.loadOutlook != nil {
		load = a.loadOutlook
	}
	return load(a.ctx, mac())
}

// DismissIntelNotice remembers that the user has closed the Intel Mac notice.
func (a *App) DismissIntelNotice() error {
	return a.store.SetIntelNoticeDismissed(true)
}

// SetIncludeCasks saves the Updates switches.
func (a *App) SetIncludeCasks(g brew.Greedy) error {
	return a.store.SetIncludeCasks(g.AutoUpdates, g.Latest)
}

// UpgradeAll upgrades every outdated package that isn't snoozed.
func (a *App) UpgradeAll(greedy brew.Greedy) string {
	title := upgradeAllTitle(greedy)
	var outdated []brew.OutdatedPackage
	if a.store.HasSnoozes() || a.store.CoolOffDays() > 0 {
		var err error
		if outdated, err = a.outdatedHeld(a.ctx, greedy); err != nil {
			return a.job().Fail(title, err.Error())
		}
	}
	skip := leftAlone(outdated, a.store.IsSnoozed)
	cmds := brew.UpgradeAllCommands(outdated, skip, greedy, a.store.CaskAppDir())
	if len(cmds) == 0 {
		return a.job().Fail(title, nothingToUpgrade)
	}
	// Formulae that change are noted one by one too, with their versions, so
	// History can offer to put one back.
	before := a.versionsBefore()
	summary, perFormula := a.record("upgrade", "all packages", false), a.recordUpgrades(before)
	note := a.openNote(func(ctx context.Context) []string {
		casks, _ := a.upgradeAllCasks(ctx, greedy)
		return casks
	})
	return a.job().StartUpgradeAllNoted(title, note, func(success bool) {
		summary(success)
		perFormula(success)
	}, cmds...)
}

// PreviewUpgradeAll works out what UpgradeAll would do, without doing it. A
// new preview replaces one that's still running.
func (a *App) PreviewUpgradeAll(greedy brew.Greedy) (brew.UpgradePlan, error) {
	ctx, done := a.preview.start(a.ctx)
	defer done()
	outdated, err := a.outdatedHeld(ctx, greedy)
	if err != nil {
		return brew.UpgradePlan{}, err
	}
	skip := leftAlone(outdated, a.store.IsSnoozed)
	cmds := brew.UpgradeAllCommands(outdated, skip, greedy, a.store.CaskAppDir())
	if len(cmds) == 0 {
		return brew.UpgradePlan{}, errors.New(nothingToUpgrade)
	}
	return brew.PlanUpgrade(ctx, cmds, outdated, skip)
}

// CancelUpgradePreview stops a PreviewUpgradeAll that's still running.
func (a *App) CancelUpgradePreview() {
	a.preview.cancel()
}

// Update is the one job allowed to run brew's own auto-update machinery --
// everywhere else we suppress it (see brew.Env), so a GUI click doesn't
// silently trigger a slow background update.
func (a *App) Update() string {
	return a.jobs.StartWithEnv("Update Homebrew", brew.EnvAllowingAutoUpdate(), "update")
}

// UpdateQuiet runs `brew update`, same as Update, but as a quiet job (see
// jobs.Manager.StartQuietWithEnv) that doesn't pop open the job console or
// a completion toast. The frontend calls this on a periodic background
// timer, roughly every 30 minutes while the app is open, so a long-running
// session picks up genuinely new releases without the user needing to click
// "Update Homebrew" themselves (see issue #88). The Dashboard's existing
// "last updated" indicator (sourced from SystemInfo.HomebrewLastUpdated)
// naturally reflects each run once it completes.
func (a *App) UpdateQuiet() string {
	return a.jobs.StartQuietWithEnv("Update Homebrew", brew.EnvAllowingAutoUpdate(), "update")
}

func (a *App) Cleanup(dryRun bool) string {
	args := []string{"cleanup"}
	if dryRun {
		args = append(args, "-n")
	}
	title := "Cleanup"
	if dryRun {
		title = "Cleanup (preview)"
	}
	return a.jobs.Start(title, args...)
}

// ClearCache runs `brew cleanup --prune=all`, which removes every cache
// entry regardless of age -- unlike the plain Cleanup above, it doesn't
// respect Homebrew's default 120-day retention (or its habit of keeping the
// most recent download around in case of reinstall). Homebrew's own safety
// checks around in-use bottles still apply.
func (a *App) ClearCache() string {
	return a.jobs.Start("Clear Cache", "cleanup", "--prune=all")
}

func (a *App) Autoremove(dryRun bool) string {
	args := []string{"autoremove"}
	title := "Remove orphaned dependencies"
	if dryRun {
		args = append(args, "--dry-run")
		title = "Remove orphaned dependencies (preview)"
	}
	return a.jobs.Start(title, args...)
}

func (a *App) Doctor() string {
	return a.jobs.StartLenient("Doctor", "doctor")
}

// DoctorWarnings runs brew doctor and returns its warnings one by one, each
// matched to its check with a fix where one is safe. It waits for brew
// doctor, which takes a little while.
func (a *App) DoctorWarnings() ([]brew.DoctorWarning, error) {
	warnings, err := brew.Doctor(a.ctx)
	a.rememberDoctor(warnings, err)
	return warnings, err
}

// doctorFixArgs is the brew command for a doctor fix. Only these two exist:
// link without --overwrite or --force changes nothing that's in the way, and
// cleanup is what Homebrew itself suggests for broken symlinks.
func doctorFixArgs(kind string, names []string) (string, []string, error) {
	switch kind {
	case "cleanup":
		return "Cleanup", []string{"cleanup"}, nil
	case "link":
		if len(names) == 0 {
			return "", nil, fmt.Errorf("nothing to link")
		}
		for _, n := range names {
			if err := brew.ValidName(n); err != nil {
				return "", nil, err
			}
		}
		return "Link " + strings.Join(names, ", "), append([]string{"link", "--formula"}, names...), nil
	}
	return "", nil, fmt.Errorf("unknown fix: %q", kind)
}

// ApplyDoctorFix runs the fix of a doctor warning.
func (a *App) ApplyDoctorFix(kind string, names []string) string {
	title, args, err := doctorFixArgs(kind, names)
	if err != nil {
		return a.jobs.Fail("Doctor fix", err.Error())
	}
	return a.jobs.Start(title, args...)
}

// pinArgs builds the brew arguments for pinning or unpinning. A cask needs
// --cask because a formula can have the same name.
func pinArgs(verb, name string, isCask bool) []string {
	if isCask {
		return []string{verb, "--cask", name}
	}
	return []string{verb, name}
}

func (a *App) Pin(name string, isCask bool) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Pin %s", name), err.Error())
	}
	return a.jobs.StartTracked(fmt.Sprintf("Pin %s", name), a.record("pin", name, isCask), pinArgs("pin", name, isCask)...)
}

func (a *App) Unpin(name string, isCask bool) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Unpin %s", name), err.Error())
	}
	return a.jobs.StartTracked(fmt.Sprintf("Unpin %s", name), a.record("unpin", name, isCask), pinArgs("unpin", name, isCask)...)
}

// BrewSettings are the Homebrew settings mead can change, as brew sees them.
func (a *App) BrewSettings() (brew.Settings, error) {
	settings, err := brew.GetSettings(a.ctx)
	home, _ := os.UserHomeDir()
	settings.Path = abbreviateHome(settings.Path, home)
	return settings, err
}

// SetBrewSetting saves a setting in the user's brew.env. An empty value turns
// an on/off setting off.
func (a *App) SetBrewSetting(name, value string) error {
	return brew.SetSetting(a.ctx, name, value)
}

// ResetBrewSetting removes a setting from the user's brew.env.
func (a *App) ResetBrewSetting(name string) error {
	return brew.ResetSetting(a.ctx, name)
}

// SetKeep marks a formula as one the user wants (keep), or as only there for
// the packages that need it, which lets Homebrew remove it as an orphan.
func (a *App) SetKeep(name string, keep bool) string {
	label, action := fmt.Sprintf("Keep %s", name), "keep"
	if !keep {
		label, action = fmt.Sprintf("Mark %s as dependency only", name), "mark as dependency only"
	}
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(label, err.Error())
	}
	return a.jobs.StartTracked(label, a.record(action, name, false), keepArgs(name, keep)...)
}

func keepArgs(name string, keep bool) []string {
	if keep {
		return []string{"tab", "--formula", "--installed-on-request", name}
	}
	return []string{"tab", "--formula", "--no-installed-on-request", name}
}

// LinkPreview lists the files that linking a formula would delete.
func (a *App) LinkPreview(name string) ([]string, error) {
	if err := brew.ValidName(name); err != nil {
		return nil, err
	}
	return brew.LinkPreview(a.ctx, name)
}

// Link links a formula. overwrite deletes files that are in the way (see
// LinkPreview), and force is needed for keg-only formulae.
func (a *App) Link(name string, overwrite, force bool) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Link %s", name), err.Error())
	}
	return a.jobs.StartTracked(fmt.Sprintf("Link %s", name), a.record("link", name, false), buildLinkArgs(name, overwrite, force)...)
}

func buildLinkArgs(name string, overwrite, force bool) []string {
	args := []string{"link", "--formula"}
	if overwrite {
		args = append(args, "--overwrite")
	}
	if force {
		args = append(args, "--force")
	}
	return append(args, name)
}

func (a *App) Unlink(name string) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Unlink %s", name), err.Error())
	}
	return a.jobs.StartTracked(fmt.Sprintf("Unlink %s", name), a.record("unlink", name, false), "unlink", name)
}

func (a *App) TapAdd(name string) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Tap %s", name), err.Error())
	}
	return a.jobs.StartTracked(fmt.Sprintf("Tap %s", name), a.record("tap", name, false), "tap", name)
}

// CheckTapURL says what's wrong with a tap's address: "invalid", "password",
// or "" when it's fine.
func (a *App) CheckTapURL(address string) string {
	switch err := brew.CheckTapURL(address); {
	case err == nil:
		return ""
	case errors.Is(err, brew.ErrTapURLPassword):
		return "password"
	default:
		return "invalid"
	}
}

// TapAddFrom adds a tap kept somewhere other than GitHub, or with change set,
// moves a tap that's already added to that address.
func (a *App) TapAddFrom(name, address string, change bool) string {
	title := fmt.Sprintf("Tap %s", name)
	args, err := brew.TapAddArgs(name, address, change)
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	env, cleanup, err := brew.TapURLEnv()
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	record := a.record("tap", name, false)
	id := a.jobs.StartTrackedWithEnv(title, env, func(success bool) {
		cleanup()
		record(success)
	}, args...)
	// A job cancelled while it waits never runs onDone, but its files go.
	a.jobs.OnNotRun(id, func(string) { cleanup() })
	return id
}

func (a *App) TapRemove(name string) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Untap %s", name), err.Error())
	}
	return a.jobs.StartTracked(fmt.Sprintf("Untap %s", name), a.record("untap", name, false), "untap", name)
}

// TapRemoveForce is offered as a retry when a plain untap fails because the
// tap still has installed formulae from it.
func (a *App) TapRemoveForce(name string) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Untap %s", name), err.Error())
	}
	return a.jobs.StartTracked(fmt.Sprintf("Force untap %s", name), a.record("untap", name, false), "untap", "--force", name)
}

// TapTrust lets Homebrew load every package in an unofficial tap. Only ever
// run after the user agrees to it, since a tap's packages can run any code.
func (a *App) TapTrust(name string) string {
	return a.setTapTrust("trust", "Trust", name)
}

// TapUntrust undoes TapTrust. Packages already installed stay installed.
func (a *App) TapUntrust(name string) string {
	return a.setTapTrust("untrust", "Untrust", name)
}

func (a *App) setTapTrust(command, verb, name string) string {
	title := fmt.Sprintf("%s %s", verb, name)
	if err := brew.ValidTrustName(name); err != nil {
		return a.job().Fail(title, err.Error())
	}
	return a.job().StartTracked(title, a.record(command, name, false), command, "--tap", name)
}

// RepairTaps puts back missing links to what taps provide, and follows any
// whose main branch was renamed.
func (a *App) RepairTaps() string {
	return a.jobs.Start("Repair taps", "tap", "--repair")
}

// RunSetup runs the step a formula runs after it's installed again.
// BrokenPackages finds formulae with missing libraries. With no names, it
// checks every installed formula.
func (a *App) BrokenPackages(names []string) ([]brew.BrokenPackage, error) {
	return brew.BrokenPackages(a.ctx, names)
}

func (a *App) RunSetup(name string) string {
	title := fmt.Sprintf("Set up %s", name)
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	return a.jobs.Start(title, "postinstall", name)
}

// ResetTargets lists what ResetHomebrew can reset.
func (a *App) ResetTargets() ([]brew.ResetTarget, error) {
	return brew.ResetTargets(a.ctx)
}

// ResetHomebrew sets Homebrew or taps back to the latest version. It looks for
// local work again first, and only deletes it when discard is set.
func (a *App) ResetHomebrew(names []string, discard bool) string {
	const title = "Reset Homebrew"
	targets, err := brew.ResetTargets(a.ctx)
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	args, err := brew.ResetArgs(targets, names, discard)
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	return a.jobs.Start(title, args...)
}

func (a *App) ServiceStart(name string) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Start service %s", name), err.Error())
	}
	return a.jobs.Start(fmt.Sprintf("Start service %s", name), "services", "start", name)
}

// ServiceRun starts a service without setting it to start at login.
func (a *App) ServiceRun(name string) string {
	title := fmt.Sprintf("Run service %s", name)
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	return a.jobs.Start(title, "services", "run", name)
}

// ServiceLog reads the end of a service's log, or of its error log.
func (a *App) ServiceLog(name string, errorLog bool) (brew.ServiceLog, error) {
	return brew.ReadServiceLog(a.ctx, name, errorLog)
}

// ServiceEnv reads the extra environment variables the user gave a service.
// They apply the next time the service is restarted.
func (a *App) ServiceEnv(name string) (brew.ServiceEnv, error) {
	env, err := brew.ReadServiceEnv(name)
	home, _ := os.UserHomeDir()
	env.Path = abbreviateHome(env.Path, home)
	return env, err
}

// SetServiceEnv saves a service's extra environment variables. Empty text
// removes the file. It doesn't restart the service.
func (a *App) SetServiceEnv(name, text string) error {
	return brew.WriteServiceEnv(name, text)
}

// RevealServiceLog shows a service's log file in the file manager, or its
// folder when nothing has been logged yet.
func (a *App) RevealServiceLog(name string, errorLog bool) error {
	path, err := brew.ServiceLogPath(a.ctx, name, errorLog)
	if err != nil {
		return err
	}
	return security.RevealPath(a.ctx, existingOrFolder(path))
}

func (a *App) ServiceStop(name string) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Stop service %s", name), err.Error())
	}
	return a.jobs.Start(fmt.Sprintf("Stop service %s", name), "services", "stop", name)
}

// ServiceKill stops a stuck service's process but leaves it registered to
// start at login.
func (a *App) ServiceKill(name string) string {
	title := fmt.Sprintf("Kill service %s", name)
	args, err := brew.ServiceKillArgs(name)
	if err != nil {
		return a.jobs.Fail(title, err.Error())
	}
	return a.jobs.Start(title, args...)
}

// RevealServiceFile shows a service's plist or unit file in the file manager.
func (a *App) RevealServiceFile(name string) error {
	path, err := brew.ServiceFile(a.ctx, name)
	if err != nil {
		return err
	}
	return security.RevealPath(a.ctx, existingOrFolder(path))
}

func (a *App) ServiceRestart(name string) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Restart service %s", name), err.Error())
	}
	return a.jobs.Start(fmt.Sprintf("Restart service %s", name), "services", "restart", name)
}

func (a *App) ServicesCleanup() string {
	return a.jobs.Start("Clean up unused services", "services", "cleanup")
}

// CancelJob stops a running job, or takes one that is still waiting its turn
// out of the queue.
func (a *App) CancelJob(id string) bool {
	return a.jobs.Cancel(id)
}

// RunJobNext moves a job that is waiting its turn to the front of the queue,
// so it starts as soon as the running job finishes.
func (a *App) RunJobNext(id string) bool {
	return a.jobs.RunNext(id)
}

// TouchIDSudoStatus reports whether fingerprint authorization for sudo is
// available on this Mac and whether it's already enabled (see package
// touchid). Used to offer it on the App Store view, since Xcode upgrades
// run sudo internally.
func (a *App) TouchIDSudoStatus() touchid.Status {
	return touchid.GetStatus()
}

// StartTouchIDSudoSetup opens a Terminal window that adds Touch ID to sudo's
// PAM config once the user types their sudo password there (macOS blocks
// mead itself from writing /etc/pam.d, see package touchid). Returns as soon
// as Terminal is open; the frontend polls TouchIDSudoStatus for the result.
// Only ever called from an explicit, confirmed user action.
func (a *App) StartTouchIDSudoSetup() error {
	return touchid.OpenSetupInTerminal()
}

// SendJobInput answers a running interactive job's prompt (currently only
// mas upgrade jobs, which run attached to a real pty -- see
// jobs.Manager.StartMas) with the given text, as if the user had typed it
// and pressed Return in a terminal.
func (a *App) SendJobInput(id string, text string) bool {
	return a.jobs.SendInput(id, text)
}

// ---- user data: favorites, tags, notes, snoozes, history ----

func (a *App) GetUserData() store.UserData {
	return a.store.Snapshot()
}

func (a *App) ToggleFavorite(name string, isCask bool) error {
	return a.store.ToggleFavorite(store.PkgKey(name, isCask))
}

func (a *App) SetTags(name string, isCask bool, tags []string) error {
	return a.store.SetTags(store.PkgKey(name, isCask), tags)
}

func (a *App) SetNote(name string, isCask bool, note string) error {
	return a.store.SetNote(store.PkgKey(name, isCask), note)
}

func (a *App) SnoozePackage(name string, isCask bool, days int) error {
	return a.store.Snooze(store.PkgKey(name, isCask), time.Now().AddDate(0, 0, days))
}

func (a *App) UnsnoozePackage(name string, isCask bool) error {
	return a.store.Unsnooze(store.PkgKey(name, isCask))
}

func (a *App) ClearHistory() error {
	return a.store.ClearHistory()
}

// CoolOffDays is how many days new versions are held back before they count
// as ready. 0 is off.
func (a *App) CoolOffDays() int {
	return a.store.CoolOffDays()
}

// SetCoolOffDays sets how many days to hold new versions back. It only changes
// what mead suggests: nothing is upgraded for you.
func (a *App) SetCoolOffDays(days int) error {
	if !cooloff.Valid(days) {
		return fmt.Errorf("a wait of %d days isn't offered", days)
	}
	return a.store.SetCoolOffDays(days)
}

func (a *App) SetCaskAppDir(dir string) error {
	return a.store.SetCaskAppDir(strings.TrimSpace(dir))
}

// ClearAllData wipes favorites/tags/notes/snoozes/history but keeps
// app-level Settings (e.g. the cask install directory).
func (a *App) ClearAllData() error {
	return a.store.ClearAll()
}

func (a *App) RevealLocalDataFile() error {
	return security.RevealPath(a.ctx, existingOrFolder(a.store.Path()))
}

// existingOrFolder returns path, or its folder when the file isn't there.
// store.json is only written the first time something is saved.
func existingOrFolder(path string) string {
	if path == "" {
		return ""
	}
	if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
		return filepath.Dir(path)
	}
	return path
}

// LocalDataPath is where store.json lives, with the home folder shown as ~.
func (a *App) LocalDataPath() string {
	home, _ := os.UserHomeDir()
	return abbreviateHome(a.store.Path(), home)
}

// abbreviateHome replaces a leading home folder with ~.
func abbreviateHome(path, home string) string {
	if home == "" {
		return path
	}
	if rel, ok := strings.CutPrefix(path, home+string(filepath.Separator)); ok {
		return "~" + string(filepath.Separator) + rel
	}
	return path
}

// ---- user data backup/restore (native file dialogs, same pattern as the
// Brewfile export/import below) ----

// ExportUserDataToFile writes the current UserData (favorites, tags, notes,
// snoozes, history, and settings) as pretty-printed JSON -- the same shape
// already persisted to disk -- to a file the user picks via a native save
// dialog. Returns the chosen path, or "" if the user cancelled.
func (a *App) ExportUserDataToFile() (string, error) {
	raw, err := json.MarshalIndent(a.store.Snapshot(), "", "  ")
	if err != nil {
		return "", err
	}
	path, err := askSavePath("Export mead data", "mead-data.json")
	if err != nil {
		return "", err
	}
	if path == "" {
		return "", nil // user cancelled
	}
	if dryrun.Skip("write " + path) {
		return path, nil
	}
	if err := os.WriteFile(path, raw, 0644); err != nil {
		return "", err
	}
	return path, nil
}

// PickUserDataFile opens a native file picker and returns the chosen path
// (empty string if cancelled), so the frontend can confirm the destructive
// replace *after* the user has actually picked a file, before calling
// ImportUserDataFromFile.
func (a *App) PickUserDataFile() (string, error) {
	return askOpenPath("Select a mead data export")
}

// ImportUserDataFromFile reads and parses the JSON file at path and
// replaces the store's favorites/tags/notes/snoozes/history with it (see
// Store.Import for what happens to Settings, and for the well-formedness
// check). A malformed or unrelated JSON file is rejected with an error
// and never touches existing state.
func (a *App) ImportUserDataFromFile(path string) error {
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var data store.UserData
	if err := json.Unmarshal(raw, &data); err != nil {
		return fmt.Errorf("not a valid JSON file: %w", err)
	}
	return a.store.Import(data)
}

// ---- Homebrew's own analytics preference (distinct from the per-command
// HOMEBREW_NO_ANALYTICS suppression in brew.Env, which only affects mead's
// own invocations) ----

func (a *App) AnalyticsEnabled() (bool, error) {
	return brew.AnalyticsEnabled(a.ctx)
}

func (a *App) AnalyticsSetEnabled(enabled bool) string {
	if enabled {
		return a.jobs.Start("Enable Homebrew analytics", "analytics", "on")
	}
	return a.jobs.Start("Disable Homebrew analytics", "analytics", "off")
}

// ---- security ----

func (a *App) ScanVulnerabilities() ([]security.VulnResult, error) {
	pkgs, err := brew.ListInstalled(a.ctx)
	if err != nil {
		return nil, err
	}
	return security.ScanVulnerabilities(a.ctx, pkgs)
}

// VerifyPackages checks installed formulae against Homebrew's signed build
// records.
func (a *App) VerifyPackages() ([]brew.VerifyResult, error) {
	pkgs, err := brew.ListInstalled(a.ctx)
	if err != nil {
		return nil, err
	}
	return brew.Verify(a.ctx, pkgs)
}

// RescanVulnerabilities scans only the named formulae, to check them again
// after an upgrade.
func (a *App) RescanVulnerabilities(names []string) ([]security.VulnResult, error) {
	pkgs, err := brew.ListInstalled(a.ctx)
	if err != nil {
		return nil, err
	}
	pkgs = slices.DeleteFunc(pkgs, func(p brew.BrewPackage) bool { return !slices.Contains(names, p.Name) })
	return security.ScanVulnerabilities(a.ctx, pkgs)
}

func (a *App) InspectCaskSecurity(name string) (*security.SecurityInfo, error) {
	pkg, err := brew.GetInfo(a.ctx, name, true)
	if err != nil {
		return nil, err
	}
	appPath := security.ResolveCaskAppPath(pkg)
	if appPath == "" {
		return nil, fmt.Errorf("couldn't find an installed .app for %s", name)
	}
	return security.InspectAppSecurity(a.ctx, appPath)
}

// InspectCaskBeforeInstall is the pre-install counterpart to
// InspectCaskSecurity (issue #50): rather than inspecting an
// already-installed cask's .app, it fetches the cask's artifact into
// Homebrew's own cache via `brew fetch --cask` -- nothing is installed,
// nothing touches /Applications -- and inspects that downloaded file
// directly. This downloads exactly what `brew install --cask` would (there
// is no lighter-weight probe for code-signing status in Homebrew's model),
// so the frontend must only call this from an explicit, opt-in action with
// an upfront download-size warning, never automatically (e.g. on tab open).
func (a *App) InspectCaskBeforeInstall(name string) (*security.PreInstallSecurityInfo, error) {
	pkg, err := brew.GetInfo(a.ctx, name, true)
	if err != nil {
		return nil, err
	}
	return security.InspectCaskBeforeInstall(a.ctx, pkg)
}

// RemoveQuarantine is synchronous (a single xattr call) so it's exposed as
// a plain error-returning method rather than a streaming job. It takes a
// cask name -- not a raw filesystem path -- and resolves the .app path
// itself via security.ResolveCaskAppPath, the same helper InspectCaskSecurity
// uses, so the frontend can't point it at an arbitrary .app bundle that mead
// doesn't actually manage.
func (a *App) RemoveQuarantine(name string) error {
	if name == "" {
		return fmt.Errorf("no cask name given")
	}
	pkg, err := brew.GetInfo(a.ctx, name, true)
	if err != nil {
		return err
	}
	appPath := security.ResolveCaskAppPath(pkg)
	if appPath == "" {
		return fmt.Errorf("couldn't find an installed .app for %s", name)
	}
	out, err := security.RemoveQuarantine(a.ctx, appPath)
	if err != nil {
		if out != "" {
			return fmt.Errorf("%s: %s", err.Error(), out)
		}
		return err
	}
	return nil
}

// CreateSnapshot is a synchronous safety net -- an instant local APFS
// snapshot, not a full Time Machine backup -- offered as an opt-in checkbox
// before destructive operations (force-uninstall, Brewfile cleanup).
func (a *App) CreateSnapshot() error {
	return security.CreateLocalSnapshot(a.ctx)
}

// installDir is where Homebrew keeps an installed package: its Caskroom
// folder for a cask, or its versioned Cellar keg for a formula.
func installDir(prefix, name string, isCask bool, version string) string {
	if isCask {
		return filepath.Join(prefix, "Caskroom", name)
	}
	return filepath.Join(prefix, "Cellar", name, version)
}

// RevealPackage shows an installed package in the file manager: the .app for
// a cask (its Caskroom folder on Linux, which has no .app bundles), or the
// Cellar keg for a formula.
func (a *App) RevealPackage(name string, isCask bool) error {
	pkg, err := brew.GetInfo(a.ctx, name, isCask)
	if err != nil {
		return err
	}
	if isCask {
		if appPath := security.ResolveCaskAppPath(pkg); appPath != "" {
			return security.RevealPath(a.ctx, appPath)
		}
		if platform.Current().HasAppBundles {
			return fmt.Errorf("couldn't find an installed .app for %s", name)
		}
	}
	if !pkg.Installed {
		return fmt.Errorf("%s isn't installed", name)
	}
	prefixOut, err := brew.RunBrew(a.ctx, "--prefix")
	if err != nil {
		return err
	}
	return security.RevealPath(a.ctx, installDir(strings.TrimSpace(prefixOut), name, isCask, pkg.InstalledVersion))
}

// CaskIcon returns a cask's app icon as a base64 "data:image/png;base64,..."
// URI, extracted lazily from the installed .app bundle the first time it's
// requested and cached in-memory (keyed by cask name) after that. It's
// called per-row/per-grid-cell as the frontend renders (the Installed list,
// the package detail pane, the Applications grid) rather than fetched for
// every installed cask up front in one batch call -- that spreads the cost
// of shelling out to plutil/sips for potentially dozens of casks across
// individual renders instead of one big call blocking the whole UI, and
// lets each view render progressively as icons resolve. The frontend caps
// how many of these it has in flight at once (see
// frontend/src/hooks/useCaskIcon.ts) rather than firing one per row
// unbounded.
//
// A miss -- no resolvable .app, no CFBundleIconFile, a corrupt Info.plist,
// a sips failure, anything -- returns "" with a nil error rather than
// propagating the underlying error. From the frontend's point of view "no
// icon" and "icon extraction failed" are the same outcome: fall back to the
// colored monogram tile. The empty result is cached too, so a cask that
// can't produce an icon isn't re-attempted (and re-shelled-out-to) on every
// render.
func (a *App) CaskIcon(name string) (string, error) {
	a.iconsMu.Lock()
	if cached, ok := a.icons[name]; ok {
		a.iconsMu.Unlock()
		return cached, nil
	}
	a.iconsMu.Unlock()

	dataURI := a.extractCaskIcon(name)

	a.iconsMu.Lock()
	if a.icons == nil {
		a.icons = map[string]string{}
	}
	a.icons[name] = dataURI
	a.iconsMu.Unlock()

	return dataURI, nil
}

// extractCaskIcon does the actual (uncached) lookup + extraction for
// CaskIcon, folding every failure mode into "" rather than an error.
func (a *App) extractCaskIcon(name string) string {
	pkg, err := brew.GetInfo(a.ctx, name, true)
	if err != nil {
		return ""
	}
	appPath := security.ResolveCaskAppPath(pkg)
	if appPath == "" {
		return ""
	}
	dataURI, err := security.ExtractAppIcon(a.ctx, appPath)
	if err != nil {
		return ""
	}
	return dataURI
}

// MasAppIcon returns a Mac App Store app's icon, same shape and caching
// behavior as CaskIcon (see its doc comment), just resolved via
// security.ResolveMasAppPath instead of a cask's manifest since a mas app
// has no Homebrew-side artifacts list to consult. Cache key is prefixed to
// keep this namespace separate from CaskIcon's, even though a real
// collision between a cask token and a mas display name is unlikely.
func (a *App) MasAppIcon(name string) (string, error) {
	cacheKey := "mas:" + name

	a.iconsMu.Lock()
	if cached, ok := a.icons[cacheKey]; ok {
		a.iconsMu.Unlock()
		return cached, nil
	}
	a.iconsMu.Unlock()

	dataURI := ""
	if appPath := security.ResolveMasAppPath(name); appPath != "" {
		if d, err := security.ExtractAppIcon(a.ctx, appPath); err == nil {
			dataURI = d
		}
	}

	a.iconsMu.Lock()
	if a.icons == nil {
		a.icons = map[string]string{}
	}
	a.icons[cacheKey] = dataURI
	a.iconsMu.Unlock()

	return dataURI, nil
}

// OpenCaskApp launches an installed cask's .app bundle via `open`, the
// double-click action in the Applications grid -- distinct from
// RevealPackage, which only selects the app in Finder without launching it.
func (a *App) OpenCaskApp(name string) error {
	pkg, err := brew.GetInfo(a.ctx, name, true)
	if err != nil {
		return err
	}
	appPath := security.ResolveCaskAppPath(pkg)
	if appPath == "" {
		return fmt.Errorf("couldn't find an installed .app for %s", name)
	}
	return security.OpenApp(a.ctx, appPath)
}

// GistLogs uploads a formula's most recent build/install logs to a GitHub
// gist via `brew gist-logs`, for easy troubleshooting/support -- it's
// quick enough to run synchronously rather than as a streaming job.
func (a *App) GistLogs(name string) (string, error) {
	if err := brew.ValidName(name); err != nil {
		return "", err
	}
	out, err := brew.RunBrew(a.ctx, "gist-logs", name)
	if err != nil {
		return "", err
	}
	if m := gistURLRe.FindString(out); m != "" {
		return m, nil
	}
	return strings.TrimSpace(out), nil
}

// ---- adopt ----

func (a *App) ScanAdoptableApps() ([]brew.AdoptCandidate, error) {
	return brew.ScanAdoptableApps(a.ctx)
}

// buildAdoptCaskArgs builds the `brew install --cask <name>` argument list
// for taking over management of an app that's already installed by hand,
// including --appdir if a custom cask install directory is configured.
// Pure so it's directly unit testable.
//
// Homebrew's --adopt only succeeds when the on-disk app is the exact same
// version as the cask being installed -- it's meant for "this is already
// the same app, just start tracking it," and hard-fails otherwise
// ("The bundle short version of ... is X but is Y for ...!"), which is
// real behavior confirmed against a live version mismatch. So --adopt is
// only used when force is false (installed and cask versions already
// match, or the match couldn't be verified); when force is true (the
// candidate's installed version differs from the cask's, i.e. adopting
// also means updating or downgrading it), --force is used instead, which
// downloads the cask's version and overwrites what's on disk. The two
// flags can't be combined (brew rejects that outright), so this is a
// choice between them, not both.
func buildAdoptCaskArgs(name string, caskAppDir string, force bool) []string {
	args := []string{"install"}
	args = append(args, caskFlagsFor(caskAppDir)...)
	if force {
		args = append(args, "--force", name)
	} else {
		args = append(args, "--adopt", name)
	}
	return args
}

// AdoptCask takes over management of an app that's already installed by
// hand. force should be true when the candidate's installed version
// differs from the cask's current version (see buildAdoptCaskArgs).
func (a *App) AdoptCask(name string, force bool) string {
	if err := brew.ValidName(name); err != nil {
		return a.jobs.Fail(fmt.Sprintf("Adopt %s", name), err.Error())
	}
	args := buildAdoptCaskArgs(name, a.store.CaskAppDir(), force)
	return a.jobs.StartTracked(fmt.Sprintf("Adopt %s", name), a.record("adopt", name, true), args...)
}

// ScanLeftovers scans the well-known ~/Library locations for orphaned
// config/cache/support files left behind by apps no longer installed via
// Homebrew (or never brew-managed at all) -- see security.ScanLeftovers for
// exactly which locations and how "orphaned" is decided. The result is a
// preview only; nothing is removed until the user selects specific items
// and confirms via DeleteLeftovers.
func (a *App) ScanLeftovers() ([]security.LeftoverItem, error) {
	return security.ScanLeftovers(a.ctx)
}

// FindAppFiles lists the files a cask's app keeps around the Mac.
func (a *App) FindAppFiles(cask string) ([]security.AppFile, error) {
	return security.FindAppFiles(a.ctx, cask)
}

// TrashAppFiles moves the chosen files of a cask's app to the Trash.
func (a *App) TrashAppFiles(cask string, paths []string) error {
	return security.TrashAppFiles(a.ctx, cask, paths)
}

// DeleteLeftovers permanently removes exactly the given paths, which must
// come from a prior ScanLeftovers result the user explicitly selected --
// see security.DeleteLeftovers for the well-known-location safety check
// applied before anything is touched. This is genuinely destructive and
// irreversible; the frontend is expected to confirm via its danger-dialog
// pattern before ever calling this.
func (a *App) DeleteLeftovers(paths []string) error {
	return security.DeleteLeftovers(a.ctx, paths)
}

// ---- Mac App Store bridge (via the `mas` CLI) ----

func (a *App) MasAvailable() bool {
	return brew.MasAvailable()
}

func (a *App) MasList() ([]brew.MasApp, error) {
	return brew.MasList(a.ctx)
}

func (a *App) MasOutdated() ([]brew.MasApp, error) {
	return brew.MasOutdated(a.ctx)
}

// buildMasUpgradeArgs builds the `mas upgrade [id]` argument list: a single
// id upgrades just that app, while an empty id upgrades everything mas
// considers outdated. Pure so the "this must be a mas job, not a brew job"
// shape is directly unit testable.
func buildMasUpgradeArgs(id string) []string {
	args := []string{"upgrade"}
	if id != "" {
		args = append(args, id)
	}
	return args
}

// buildMasUpgradeTitle builds the human-readable job title for
// MasUpgrade/MasUpgradeAll -- pulled out alongside buildMasUpgradeArgs so
// both are independently unit testable.
func buildMasUpgradeTitle(id string) string {
	if id != "" {
		return fmt.Sprintf("Upgrade App Store app %s", id)
	}
	return "Upgrade all App Store apps"
}

// MasUpgrade and MasUpgradeAll run through jobs.Manager.StartMas, which sets
// SUDO_ASKPASS on the mas subprocess (see askpass.go) so that if mas's
// underlying install process needs sudo partway through -- Xcode's App
// Store delivery pipeline is the known case -- it can prompt for a password
// via a native dialog instead of failing outright with sudo's "a terminal
// is required to read the password". An earlier version of this ran the
// whole mas invocation elevated (mirroring brew uninstall's elevation
// retry), which broke Xcode's installer differently: it needs mas running
// as the real, logged-in user to reach the App Store session, not as root.
func (a *App) MasUpgrade(id string) string {
	if id == "" {
		return a.jobs.Fail("App Store upgrade", "missing app id")
	}
	return a.jobs.StartMas(buildMasUpgradeTitle(id), buildMasUpgradeArgs(id)...)
}

// MasSearch searches the App Store. It reaches Apple's servers through mas.
func (a *App) MasSearch(term string) ([]brew.MasSearchResult, error) {
	return brew.MasSearch(a.ctx, term)
}

// validMasID reports whether id is a numeric App Store ID, so a stray value
// can't turn into a mas flag.
func validMasID(id string) bool {
	if id == "" {
		return false
	}
	for _, r := range id {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

// buildMasInstallArgs: `mas get` for free apps (it also installs apps the
// user already got), `mas install` for paid apps, which only works if the
// user bought them before.
func buildMasInstallArgs(id string, free bool) []string {
	if free {
		return []string{"get", id}
	}
	return []string{"install", id}
}

func buildMasUninstallArgs(id string) []string {
	return []string{"uninstall", id}
}

// MasInstall and MasUninstall run as mas jobs like MasUpgrade, so mas asks
// for administrator access through the job's pty (Touch ID or password).
func (a *App) MasInstall(id string, free bool) string {
	if !validMasID(id) {
		return a.jobs.Fail("App Store install", "invalid app id")
	}
	return a.jobs.StartMas("Install App Store app "+id, buildMasInstallArgs(id, free)...)
}

func (a *App) MasUninstall(id string) string {
	if !validMasID(id) {
		return a.jobs.Fail("App Store uninstall", "invalid app id")
	}
	return a.jobs.StartMas("Uninstall App Store app "+id, buildMasUninstallArgs(id)...)
}

func (a *App) MasUpgradeAll() string {
	return a.jobs.StartMas(buildMasUpgradeTitle(""), buildMasUpgradeArgs("")...)
}

// ---- Brewfile import/export (native file dialogs) ----

// ExportBrewfileToFile saves a Brewfile of everything installed, leaving out
// the entry types in without.
func (a *App) ExportBrewfileToFile(without []string) (string, error) {
	args, err := brew.BundleDumpArgs(without)
	if err != nil {
		return "", err
	}
	content, err := brew.RunBrew(a.ctx, args...)
	if err != nil {
		return "", err
	}
	path, err := askSavePath("Export Brewfile", "Brewfile")
	if err != nil {
		return "", err
	}
	if path == "" {
		return "", nil // user cancelled
	}
	if dryrun.Skip("write " + path) {
		return path, nil
	}
	if err := os.WriteFile(path, []byte(content), 0644); err != nil {
		return "", err
	}
	return path, nil
}

// ImportBrewfile installs what a Brewfile lists. Without upgrade, packages that
// are already installed stay at their version unless something new needs them.
func (a *App) ImportBrewfile(upgrade bool) string {
	path, err := askOpenPath("Select a Brewfile")
	if err != nil {
		return a.jobs.Fail("Import Brewfile", err.Error())
	}
	if path == "" {
		return a.jobs.Fail("Import Brewfile", "cancelled")
	}
	return a.jobs.Start("Import Brewfile", brew.BundleInstallArgs(path, upgrade)...)
}

// PickBrewfile opens a native file picker and returns the chosen path (empty
// string if cancelled), for the Check/List/Cleanup flows below which all
// operate against a single Brewfile the user selects once.
func (a *App) PickBrewfile() (string, error) {
	return askOpenPath("Select a Brewfile")
}

func (a *App) BundleCheck(path string) (string, error) {
	return brew.BundleCheck(a.ctx, path)
}

func (a *App) BundleList(path string) (string, error) {
	return brew.BundleList(a.ctx, path)
}

func (a *App) BundleCleanupPreview(path string) ([]brew.BundleCleanupItem, error) {
	return brew.BundleCleanupPreview(a.ctx, path)
}

func (a *App) BundleCleanup(path string) string {
	return a.jobs.Start("Brewfile cleanup", "bundle", "cleanup", "--force", "--file="+path)
}

// CleanupSuggestions looks for packages worth removing, from evidence of use:
// when a program was last run, when an app was last opened, and whether
// anything still needs the package. It only looks. Removing is up to the user,
// who picks from the list and goes through the normal uninstall approval.
// Pinned packages, ones something needs, ones in the kept Brewfile and
// favorites are never suggested.
func (a *App) CleanupSuggestions() (*cleanup.Report, error) {
	src := cleanup.RealSource()
	if a.cleanupSource != nil {
		src = a.cleanupSource()
	}
	return cleanup.Scan(a.ctx, src, a.cleanupOptions())
}

func (a *App) cleanupOptions() cleanup.Options {
	favorites := a.store.Snapshot().Favorites
	return cleanup.Options{
		Kept:     cleanup.KeptInFile(a.brewfilePath()),
		Favorite: func(name string, isCask bool) bool { return favorites[store.PkgKey(name, isCask)] },
	}
}
