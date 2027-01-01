package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"mead/internal/armmove"
	"mead/internal/brew"
	"mead/internal/cleanup"
	"mead/internal/cooloff"
	"mead/internal/envsync"
	"mead/internal/installpreview"
	"mead/internal/move"
	"mead/internal/platform"
	"mead/internal/projectscan"
	"mead/internal/releasenotes"
	"mead/internal/runningapps"
	"mead/internal/security"
	"mead/internal/setupcheck"
	"mead/internal/snapshots"
	"mead/internal/store"
	"mead/internal/trytool"
)

// Real answers from this Mac's Homebrew and mead's own data.
type Real struct {
	// Launch opens mead when a change needs it and it isn't running.
	Launch func() error
	// UserData reads mead's data afresh, so the answers follow what the user
	// has done in the app since the assistant started this server.
	UserData func() store.UserData
	// Rules reads the user's house rules, and whether they are on. Blank means
	// mead's own data. Tests replace it.
	Rules func() ([]string, bool)
	// SnapshotDir is the folder of snapshots. Blank means mead's own.
	SnapshotDir string
	// DumpBrewfile and ListPackages replace `brew bundle dump` and the list
	// of installed packages, in tests.
	DumpBrewfile func(ctx context.Context) (string, error)
	ListPackages func(ctx context.Context) ([]brew.BrewPackage, error)
	// OpenApps says which apps of casks are open. Tests replace it.
	OpenApps func(ctx context.Context, casks []string) ([]runningapps.App, error)
	// FindDuplicates replaces the scan for duplicate installs, in tests.
	FindDuplicates func(ctx context.Context) ([]brew.DuplicateGroup, error)
	// PermissionsPath is the assistants file. The activity log goes next to it.
	PermissionsPath string

	// EnvSync replaces where version managers are looked for, in tests.
	EnvSync func(envsync.Inputs) envsync.Inputs
	// ArmSource replaces where the Apple Silicon move looks, in tests.
	ArmSource func(armmove.Source) armmove.Source

	// ProjectSource replaces where project plans look at this Mac, in tests.
	ProjectSource *projectscan.Source

	// Previewer works out install previews. Tests replace it.
	Previewer     *installpreview.Previewer
	previewerOnce sync.Once

	namesMu sync.Mutex
	names   map[string]string // what each assistant is called, by what it calls itself
}

// NewReal reads mead's data from where the app keeps it.
func NewReal() *Real {
	return &Real{
		UserData: func() store.UserData {
			s, err := store.NewStore()
			if err != nil {
				return store.UserData{}
			}
			return s.Snapshot()
		},
		PermissionsPath: PermissionsFile(),
		Launch:          launchMead,
	}
}

func (r *Real) Installed(ctx context.Context) ([]Package, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return nil, err
	}
	return installed(pkgs, r.data(), r.latestVersions(ctx)), nil
}

// latestVersions maps each outdated package to the version an upgrade would
// install, from the one outdated listing. It's empty if that fails, and the
// caller falls back to the version brew reports.
func (r *Real) latestVersions(ctx context.Context) map[string]string {
	pkgs, err := brew.Outdated(ctx, brew.Greedy{})
	if err != nil {
		return nil
	}
	out := make(map[string]string, len(pkgs))
	for _, p := range pkgs {
		out[store.PkgKey(p.Name, p.IsCask)] = p.CurrentVersion
	}
	return out
}

func (r *Real) Collections() []brew.Collection {
	return brew.GetCollections(platform.Current().HasAppBundles)
}

func (r *Real) Brewfile(ctx context.Context, tag string) (string, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return "", err
	}
	return makeBrewfile(pkgs, r.data(), tag), nil
}

func (r *Real) CheckBrewfile(ctx context.Context, text string) (*BrewfileCheck, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return nil, err
	}
	taps, err := brew.Taps(ctx)
	if err != nil {
		return nil, err
	}
	names := []string{}
	for _, t := range taps {
		names = append(names, t.Name)
	}
	return checkBrewfile(text, pkgs, names)
}

func (r *Real) snapshotDir() string {
	if r.SnapshotDir != "" {
		return r.SnapshotDir
	}
	return snapshots.DefaultDir()
}

// Snapshots lists mead's snapshots of what is installed. It reads files only.
func (r *Real) Snapshots(context.Context) ([]SnapshotRef, error) {
	return snapshotRefs(snapshots.List(r.snapshotDir())), nil
}

// DiffSnapshot compares a snapshot with what is installed now.
func (r *Real) DiffSnapshot(ctx context.Context, id string) (*SnapshotDiffAnswer, error) {
	dir := r.snapshotDir()
	if id == "" {
		latest := snapshots.Latest(dir)
		if latest == nil {
			return nil, errors.New("there are no snapshots yet. The user can save one in mead, under Maintenance, Snapshots")
		}
		id = latest.ID
	}
	snap, err := snapshots.Get(dir, id)
	if err != nil {
		return nil, err
	}
	dump := r.DumpBrewfile
	if dump == nil {
		dump = func(ctx context.Context) (string, error) {
			return brew.ReadBrewfile(ctx)
		}
	}
	text, err := dump(ctx)
	if err != nil {
		return nil, err
	}
	list := r.ListPackages
	if list == nil {
		list = brew.ListInstalled
	}
	pkgs, err := list(ctx)
	if err != nil {
		return nil, err
	}
	return snapshotAnswer(snapshots.CompareNow(snap, text, pkgs)), nil
}

// DescribeMoveBundle reads a bundle the assistant names. Only an absolute path
// to a .zip that is a valid bundle is answered, and the file is never changed.
func (r *Real) DescribeMoveBundle(_ context.Context, file string) (*move.Summary, error) {
	if !filepath.IsAbs(file) || !strings.EqualFold(filepath.Ext(file), ".zip") {
		return nil, errors.New("give the full path of a bundle file ending in .zip")
	}
	b, err := move.ReadFile(filepath.Clean(file))
	if err != nil {
		return nil, err
	}
	s := move.Summarize(b)
	return &s, nil
}

// ScanProject reads a project folder and works out what it needs. It opens
// only the well-known manifest files (see package projectscan), and the answer
// carries names and versions, never text from them.
func (r *Real) ScanProject(ctx context.Context, path string) (*ProjectAnswer, error) {
	src := projectscan.Source{}
	if r.ProjectSource != nil {
		src = *r.ProjectSource
	}
	plan, err := projectscan.Load(ctx, path, src)
	if err != nil {
		return nil, err
	}
	in := envsync.LiveInputs()
	if r.EnvSync != nil {
		in = r.EnvSync(in)
	}
	out := &ProjectAnswer{Plan: plan, VersionManagers: envsync.Load(in)}
	var refs []PackageRef
	for _, it := range plan.Items {
		if it.Selected && it.Formula != "" {
			refs = append(refs, PackageRef{Name: it.Formula})
		}
	}
	if len(refs) == 0 {
		return out, nil
	}
	if len(refs) > MaxPackages*3 {
		refs = refs[:MaxPackages*3]
		out.PreviewNote = "Sizes are for the first 30 tools only."
	}
	pv, err := r.PlanInstall(ctx, refs)
	if err != nil {
		out.PreviewNote = "Sizes and trust couldn't be worked out: " + err.Error()
		return out, nil
	}
	out.InstallPreview = pv
	return out, nil
}

func (r *Real) Outdated(ctx context.Context) ([]Update, error) {
	pkgs, err := brew.Outdated(ctx, brew.Greedy{})
	if err != nil {
		return nil, err
	}
	data := r.data()
	return updates(r.held(ctx, pkgs, data), data), nil
}

// held sets how long each package is held back by the user's wait. Only the
// app notes when versions came out, so a version it hasn't seen yet counts
// as new.
func (r *Real) held(ctx context.Context, pkgs []brew.OutdatedPackage, data store.UserData) []brew.OutdatedPackage {
	h := cooloff.Holder{
		Settings: func() int { return data.Settings.CoolOffDays },
		Seen: func(key, version string) (time.Time, bool) {
			return store.FirstSeenIn(data.FirstSeen, key, version)
		},
		Scan: security.ScanVulnerabilities,
		Now:  time.Now,
	}
	return h.Apply(ctx, pkgs)
}

func (r *Real) Search(ctx context.Context, query string) ([]Package, error) {
	found, err := brew.Search(ctx, query, false)
	if err != nil {
		return nil, err
	}
	return searchResults(found), nil
}

func (r *Real) ReleaseNotes(ctx context.Context, name string, cask bool) (*releasenotes.Notes, error) {
	if err := brew.ValidName(name); err != nil {
		return nil, err
	}
	p, err := brew.GetInfo(ctx, name, cask)
	if err != nil {
		return nil, err
	}
	notes, err := releasenotes.Default.ForPackage(ctx, p)
	if err != nil {
		return nil, err
	}
	return &notes, nil
}

func (r *Real) Info(ctx context.Context, name string, cask bool) (*Details, error) {
	if err := brew.ValidName(name); err != nil {
		return nil, err
	}
	p, err := brew.GetInfo(ctx, name, cask)
	if err != nil {
		return nil, err
	}
	d := details(p, r.data(), r.latestVersions(ctx))
	if p.Installed && !p.IsCask {
		runner := &trytool.Runner{BrewPath: brew.ResolveBrewPath, Env: brew.Env}
		found := runner.FormulaCommands(ctx, name)
		for _, c := range found.Commands {
			d.Commands = append(d.Commands, Command{Name: c.Name, Line: c.Line, OnPath: c.OnPath})
		}
		d.KegOnly = found.KegOnly
		if services, err := brew.Services(ctx); err == nil {
			for _, s := range services {
				d.IsService = d.IsService || s.Name == p.Name
			}
		}
	}
	if !p.Installed {
		// The package's own details stand even when the preview can't be made.
		if pv, err := r.PlanInstall(ctx, []PackageRef{{Name: name, Cask: cask}}); err == nil {
			d.InstallPreview = pv
		}
	}
	return d, nil
}

// previewer is what works out install previews. It follows the user's choice
// about size lookups, which the app saves in its data.
func (r *Real) previewer() *installpreview.Previewer {
	r.previewerOnce.Do(func() {
		if r.Previewer == nil {
			r.Previewer = installpreview.New(func() bool { return !r.data().Settings.PreviewLookupsOff })
		}
	})
	return r.Previewer
}

// PlanInstall is what installing the packages would do. It installs nothing.
func (r *Real) PlanInstall(ctx context.Context, packages []PackageRef) (*installpreview.Preview, error) {
	targets := make([]installpreview.Target, len(packages))
	for i, p := range packages {
		targets[i] = installpreview.Target{Name: p.Name, IsCask: p.Cask}
	}
	ctx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	return r.previewer().Preview(ctx, targets, installpreview.Options{Vulns: true})
}

func (r *Real) Vulnerable(ctx context.Context) ([]Vulnerable, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return nil, err
	}
	results, err := security.ScanVulnerabilities(ctx, pkgs)
	if err != nil {
		return nil, err
	}
	return vulnerable(results), nil
}

func (r *Real) Verify(ctx context.Context) (*Verification, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return nil, err
	}
	results, err := brew.Verify(ctx, pkgs)
	if err != nil {
		return nil, err
	}
	return verification(results), nil
}

func (r *Real) Broken(ctx context.Context) ([]Broken, error) {
	found, err := brew.BrokenPackages(ctx, nil)
	if err != nil {
		return nil, err
	}
	out := []Broken{}
	for _, b := range found {
		out = append(out, Broken{Name: b.Name, Missing: b.Missing})
	}
	return out, nil
}

// Casks checks every installed cask against the disk. It only reads.
func (r *Real) Casks(ctx context.Context) (*brew.CaskCheck, error) {
	s := r.data().Settings
	c, err := brew.CheckCasks(ctx, s.CaskAppDir, s.SkippedCasks)
	if err != nil {
		return nil, err
	}
	return &c, nil
}

// Trust reads Homebrew's trust list and which installed taps aren't trusted.
// It only reads, and mead has no tool that changes either.
func (r *Real) Trust(ctx context.Context) (*TrustAnswer, error) {
	list, err := brew.LoadTrust(ctx)
	if err != nil {
		return nil, err
	}
	answer := &TrustAnswer{Supported: list.Supported, Trusted: list.Entries, UntrustedTaps: []string{}}
	if taps, err := brew.Taps(ctx); err == nil {
		for _, t := range taps {
			if t.Trust == brew.TapUntrusted {
				answer.UntrustedTaps = append(answer.UntrustedTaps, t.Name)
			}
		}
	}
	return answer, nil
}

func (r *Real) Outlook(ctx context.Context) (*brew.Outlook, error) {
	return brew.LoadOutlook(ctx, platform.CurrentMac())
}

// Setup checks how Homebrew is set up on this Mac. It only reads.
func (r *Real) Setup(ctx context.Context) (*setupcheck.Report, error) {
	rep := setupcheck.Load(ctx, setupcheck.Source{})
	return &rep, nil
}

func (r *Real) Health(ctx context.Context) (*Health, error) {
	info, err := brew.GetSystemInfo(ctx)
	if err != nil {
		return nil, err
	}
	return &Health{
		Homebrew: info.BrewVersion, Formulae: info.InstalledForm, Casks: info.InstalledCask,
		Outdated: info.OutdatedCount, Deprecated: info.DeprecatedCount, Disabled: info.DisabledCount, Pinned: info.PinnedCount,
	}, nil
}

// Changes is what happened to packages since a time.
func (r *Real) Changes(ctx context.Context, since, until time.Time) ([]Change, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return nil, err
	}
	return recentChanges(pkgs, r.data().History, since, until), nil
}

func (r *Real) Services(ctx context.Context) ([]ServiceState, error) {
	services, err := brew.Services(ctx)
	if err != nil {
		return nil, err
	}
	return serviceStates(services), nil
}

func (r *Real) Doctor(ctx context.Context) ([]brew.DoctorWarning, error) {
	return brew.Doctor(ctx)
}

// Plan is what upgrading everything would do. It changes nothing.
func (r *Real) Plan(ctx context.Context) (*Plan, error) {
	outdated, err := brew.Outdated(ctx, brew.Greedy{})
	if err != nil {
		return nil, err
	}
	data := r.data()
	outdated = r.held(ctx, outdated, data)
	snoozed := func(name string, cask bool) bool {
		if store.SnoozeActive(data.Snoozed[store.PkgKey(name, cask)]) {
			return true
		}
		for _, p := range outdated {
			if p.Name == name && p.IsCask == cask {
				return p.HeldDays > 0
			}
		}
		return false
	}
	skipped := leftOut(outdated, data)
	cmds := brew.UpgradeAllCommands(outdated, snoozed, brew.Greedy{}, data.Settings.CaskAppDir)
	if len(cmds) == 0 {
		return &Plan{Upgrades: []PlanItem{}, LeftOut: skipped}, nil
	}
	p, err := brew.PlanUpgrade(ctx, cmds, outdated, snoozed)
	if err != nil {
		return nil, err
	}
	advisories, vulnErr := r.advisories(ctx, outdated)
	plan := planFrom(p, skipped, advisories)
	plan.RunningApps = r.runningInPlan(ctx, outdated, snoozed)
	if vulnErr != nil {
		plan.VulnerabilitiesUnknown = vulnErr.Error()
	}
	return &plan, nil
}

// runningInPlan are the open apps of the casks an upgrade of everything would upgrade.
func (r *Real) runningInPlan(ctx context.Context, outdated []brew.OutdatedPackage, snoozed func(name string, cask bool) bool) []RunningApp {
	var casks []string
	for _, o := range outdated {
		if o.IsCask && !o.Pinned && !snoozed(o.Name, true) {
			casks = append(casks, o.Name)
		}
	}
	var out []RunningApp
	for _, a := range r.openApps(ctx, casks) {
		out = append(out, RunningApp{Name: a.Name, Cask: a.Cask})
	}
	return out
}

// openApps are the open apps of the casks. If they can't be found out, none
// are reported: the answer is only a warning.
func (r *Real) openApps(ctx context.Context, casks []string) []runningapps.App {
	if len(casks) == 0 {
		return nil
	}
	find := r.OpenApps
	if find == nil {
		find = func(ctx context.Context, casks []string) ([]runningapps.App, error) {
			pkgs, err := brew.CaskInfos(ctx, casks)
			if err != nil {
				return nil, err
			}
			return runningapps.Finder{Dirs: []string{r.data().Settings.CaskAppDir}}.Find(ctx, pkgs)
		}
	}
	apps, err := find(ctx, casks)
	if err != nil {
		return nil
	}
	return apps
}

// Duplicates is what is installed twice. It only reads.
func (r *Real) Duplicates(ctx context.Context) (*DuplicatesAnswer, error) {
	find := r.FindDuplicates
	if find == nil {
		dirs := []string{"/Applications"}
		if home, err := os.UserHomeDir(); err == nil {
			dirs = append(dirs, filepath.Join(home, "Applications"))
		}
		if d := r.data().Settings.CaskAppDir; d != "" {
			dirs = append(dirs, d)
		}
		find = func(ctx context.Context) ([]brew.DuplicateGroup, error) {
			return brew.FindDuplicates(ctx, dirs, func(path string) bool {
				_, err := os.Stat(filepath.Join(path, "Contents", "_MASReceipt", "receipt"))
				return err == nil
			})
		}
	}
	groups, err := find(ctx)
	if err != nil {
		return nil, err
	}
	return &DuplicatesAnswer{Groups: groups}, nil
}

// advisories is the open vulnerabilities in the outdated formulae.
func (r *Real) advisories(ctx context.Context, outdated []brew.OutdatedPackage) (map[string][]string, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return nil, err
	}
	names := map[string]bool{}
	for _, p := range outdated {
		names[p.Name] = !p.IsCask
	}
	targets := []brew.BrewPackage{}
	for _, p := range pkgs {
		if !p.IsCask && names[p.Name] {
			targets = append(targets, p)
		}
	}
	found := map[string][]string{}
	if len(targets) == 0 {
		return found, nil
	}
	results, err := security.ScanVulnerabilities(ctx, targets)
	if err != nil {
		return found, err
	}
	for _, v := range vulnerable(results) {
		found[v.Name] = v.Advisory
	}
	return found, nil
}

// CheckApp checks an installed app, or one already downloaded. Otherwise it
// asks the user to approve the download first, because checking it opens
// the disk image.
func (r *Real) CheckApp(ctx context.Context, name, client string) (*AppCheck, error) {
	if err := brew.ValidName(name); err != nil {
		return nil, err
	}
	pkg, err := brew.GetInfo(ctx, name, true)
	if err != nil {
		return nil, err
	}
	if pkg.Installed {
		if path := security.ResolveCaskAppPath(pkg); path != "" {
			s, err := security.InspectAppSecurity(ctx, path)
			if err != nil {
				return nil, err
			}
			c := installedAppCheck(pkg.Name, s)
			return &c, nil
		}
	}
	path, cached, err := brew.CachedCask(ctx, pkg.Name)
	if err != nil {
		return nil, err
	}
	if !cached {
		res, err := r.Change(ctx, ChangeRequest{Action: Download, Name: pkg.Name, Cask: true, Client: client})
		if err != nil {
			return nil, err
		}
		if !res.Done {
			return nil, errors.New(res.Message)
		}
	}
	c := downloadedAppCheck(pkg.Name, security.InspectDownloadedCask(ctx, pkg.Name, path))
	return &c, nil
}

func (r *Real) WhyInstalled(ctx context.Context, name string, cask bool) (*WhyInstalled, error) {
	if err := brew.ValidName(name); err != nil {
		return nil, err
	}
	p, err := brew.GetInfo(ctx, name, cask)
	if err != nil {
		return nil, err
	}
	neededBy := []string{}
	if !p.IsCask && p.Installed {
		if neededBy, err = brew.Uses(ctx, p.Name); err != nil {
			return nil, err
		}
	}
	w := whyInstalled(p, neededBy, r.data())
	return &w, nil
}

func (r *Real) DiskUsage(ctx context.Context) (*DiskUsage, error) {
	largest, err := brew.LargestInstalled(ctx, 15)
	if err != nil {
		return nil, err
	}
	cache, err := brew.GetCacheInfo(ctx)
	if err != nil {
		return nil, err
	}
	freed, err := brew.CleanupWouldFree(ctx)
	if err != nil {
		return nil, err
	}
	d := diskUsage(largest, cache, freed)
	return &d, nil
}

func (r *Real) Leftovers(ctx context.Context) ([]Leftover, error) {
	items, err := security.ScanLeftovers(ctx)
	if err != nil {
		return nil, err
	}
	return leftovers(items), nil
}

// CleanupSuggestions looks at what is installed and what's been used. Favorites
// are only protected, and so only named, when the user shares them.
func (r *Real) CleanupSuggestions(ctx context.Context) (*cleanup.Report, error) {
	data := r.data()
	path := data.Settings.BrewfilePath
	if path == "" {
		home, _ := os.UserHomeDir()
		path = brew.DefaultBrewfilePath(os.Getenv, home, func(p string) bool {
			info, err := os.Stat(p)
			return err == nil && !info.IsDir()
		})
	}
	return cleanup.Scan(ctx, cleanup.RealSource(), cleanup.Options{
		Kept:     cleanup.KeptInFile(path),
		Favorite: func(name string, isCask bool) bool { return data.Favorites[store.PkgKey(name, isCask)] },
	})
}

// Tools says whether this Mac has each command, without running any.
func (r *Real) Tools(ctx context.Context, commands []string) ([]Tool, error) {
	prefix, err := brew.RunBrew(ctx, "--prefix")
	if err != nil {
		return nil, err
	}
	prefix = strings.TrimSpace(prefix)
	providers, err := brew.CommandProviders(ctx, commands)
	if err != nil {
		return nil, err
	}
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return nil, err
	}
	home, _ := os.UserHomeDir()
	return checkTools(prefix, commands, providers, pkgs, commandFinder(prefix, home)), nil
}

// Permissions reads the user's choices afresh.
// Record logs a call with who asked, as the approval prompt names them.
func (r *Real) Record(a Activity) {
	r.namesMu.Lock()
	if r.names == nil {
		r.names = map[string]string{}
	}
	name, ok := r.names[a.Assistant]
	if !ok {
		name = CallerName(a.Assistant)
		r.names[a.Assistant] = name
	}
	r.namesMu.Unlock()
	a.Assistant = name
	_ = RecordActivity(activityFileFor(r.PermissionsPath), a)
}

func (r *Real) Permissions() Permissions {
	return LoadPermissions(r.PermissionsPath)
}

// data is mead's data, without notes, tags and favorites unless the user shares them.
func (r *Real) data() store.UserData {
	var d store.UserData
	if r.UserData != nil {
		d = r.UserData()
	}
	if !r.Permissions().ShareNotes {
		d.Notes, d.Tags, d.Favorites = nil, nil, nil
	}
	return d
}

// Change asks the running mead app, starting it if it isn't open. The app
// asks the person to approve, so this can take a while.
func (r *Real) Change(ctx context.Context, req ChangeRequest) (ChangeResult, error) {
	req.Client = CallerName(req.Client)
	path := SocketPath()
	res, err := SendChange(ctx, path, req)
	if !errors.Is(err, errNotRunning) {
		return res, err
	}
	if err := r.Launch(); err != nil {
		return ChangeResult{}, errors.New("mead isn't open, and couldn't be started. Ask the user to open mead and try again")
	}
	deadline := time.Now().Add(20 * time.Second)
	for {
		res, err = SendChange(ctx, path, req)
		if !errors.Is(err, errNotRunning) || time.Now().After(deadline) {
			return res, err
		}
		select {
		case <-ctx.Done():
			return ChangeResult{}, ctx.Err()
		case <-time.After(300 * time.Millisecond):
		}
	}
}

// launchMead opens the mead.app this program is in, with only its menu bar
// item, so it can ask the person to approve.
func launchMead() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	bundle, _, ok := strings.Cut(exe, ".app/")
	if !ok {
		return errors.New("not inside mead.app")
	}
	return exec.Command("/usr/bin/open", "-g", "-a", bundle+".app", "--args", "--background").Run()
}

func withUserData(p Package, data store.UserData) Package {
	key := store.PkgKey(p.Name, p.Cask)
	p.Favorite = data.Favorites[key]
	p.Tags = data.Tags[key]
	return p
}

func installed(pkgs []brew.BrewPackage, data store.UserData, latest map[string]string) []Package {
	out := []Package{}
	for _, p := range pkgs {
		version := p.InstalledVersion
		if version == "" {
			version = p.Version
		}
		pkg := Package{
			Name: p.Name, Cask: p.IsCask, Version: version, Description: p.Desc, Outdated: p.Outdated, Pinned: p.Pinned,
		}
		if v, ok := latest[store.PkgKey(p.Name, p.IsCask)]; ok {
			pkg.Outdated, pkg.LatestVersion = true, v
		} else if p.Outdated && p.Version != version {
			// brew info lists the newest version as its version.
			pkg.LatestVersion = p.Version
		}
		out = append(out, withUserData(pkg, data))
	}
	return out
}

func updates(pkgs []brew.OutdatedPackage, data store.UserData) []Update {
	out := []Update{}
	for _, p := range pkgs {
		installedVersion := ""
		if n := len(p.InstalledVersions); n > 0 {
			installedVersion = p.InstalledVersions[n-1]
		}
		out = append(out, Update{
			Name: p.Name, Cask: p.IsCask, Installed: installedVersion, Latest: p.CurrentVersion, Pinned: p.Pinned,
			HeldDays: p.HeldDays, SecurityFix: p.SecurityFix,
			Snoozed: store.SnoozeActive(data.Snoozed[store.PkgKey(p.Name, p.IsCask)]),
		})
	}
	return out
}

func searchResults(found []brew.SearchResult) []Package {
	out := []Package{}
	for _, s := range found {
		out = append(out, Package{Name: s.Name, Cask: s.IsCask, Version: s.Version, Description: s.Desc})
	}
	return out
}

func details(p *brew.BrewPackage, data store.UserData, latest map[string]string) *Details {
	pkg := installed([]brew.BrewPackage{*p}, data, latest)[0]
	return &Details{
		Package: pkg, Homepage: p.Homepage, License: p.License, Installed: p.Installed,
		Dependencies: p.Dependencies, Caveats: p.Caveats, Note: data.Notes[store.PkgKey(p.Name, p.IsCask)],
		Deprecation: deprecation(p.Deprecation),
	}
}

func deprecation(d *brew.Deprecation) *Deprecation {
	if d == nil {
		return nil
	}
	status := "deprecated"
	if d.Disabled {
		status = "disabled"
	}
	return &Deprecation{
		Status: status, Reason: d.Reason, DeprecatedOn: d.DeprecatedOn, DisableOn: d.DisableOn,
		Replacement: d.Replacement, ReplacementCask: d.ReplacementIsCask,
	}
}

func vulnerable(results []security.VulnResult) []Vulnerable {
	out := []Vulnerable{}
	for _, r := range results {
		if len(r.Open) == 0 {
			continue
		}
		v := Vulnerable{Name: r.Name, Version: r.Version}
		for _, o := range r.Open {
			line := fmt.Sprintf("%s (%s)", o.ID, o.Severity)
			if o.Summary != "" {
				line += ": " + o.Summary
			}
			v.Advisory = append(v.Advisory, line)
		}
		out = append(out, v)
	}
	return out
}

func verification(results []brew.VerifyResult) *Verification {
	v := &Verification{}
	for _, r := range results {
		switch r.Status {
		case brew.VerifyVerified:
			v.Verified++
		case brew.VerifyFailed:
			v.Failed = append(v.Failed, fmt.Sprintf("%s: %s", r.Name, r.Reason))
		default:
			v.NotChecked = append(v.NotChecked, r.Name)
		}
	}
	return v
}
