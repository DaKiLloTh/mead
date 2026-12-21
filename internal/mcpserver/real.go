package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
	"mead/internal/store"
)

// Real answers from this Mac's Homebrew and mead's own data.
type Real struct {
	// Launch opens mead when a change needs it and it isn't running.
	Launch func() error
	// UserData reads mead's data afresh, so the answers follow what the user
	// has done in the app since the assistant started this server.
	UserData func() store.UserData
	// PermissionsPath is the assistants file.
	PermissionsPath string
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
	return installed(pkgs, r.data()), nil
}

func (r *Real) Outdated(ctx context.Context) ([]Update, error) {
	pkgs, err := brew.Outdated(ctx, false)
	if err != nil {
		return nil, err
	}
	return updates(pkgs, r.data()), nil
}

func (r *Real) Search(ctx context.Context, query string) ([]Package, error) {
	found, err := brew.Search(ctx, query, false)
	if err != nil {
		return nil, err
	}
	return searchResults(found), nil
}

func (r *Real) Info(ctx context.Context, name string, cask bool) (*Details, error) {
	if err := brew.ValidName(name); err != nil {
		return nil, err
	}
	p, err := brew.GetInfo(ctx, name, cask)
	if err != nil {
		return nil, err
	}
	return details(p, r.data()), nil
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
func (r *Real) Changes(ctx context.Context, since time.Time) ([]Change, error) {
	pkgs, err := brew.ListInstalled(ctx)
	if err != nil {
		return nil, err
	}
	return recentChanges(pkgs, r.data().History, since), nil
}

func (r *Real) Services(ctx context.Context) ([]ServiceState, error) {
	services, err := brew.Services(ctx)
	if err != nil {
		return nil, err
	}
	return serviceStates(services), nil
}

func (r *Real) Doctor(ctx context.Context) ([]string, error) {
	return brew.Doctor(ctx)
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
func (r *Real) Permissions() Permissions {
	return LoadPermissions(r.PermissionsPath)
}

// data is mead's data, without notes, tags and favorites unless the user shares them.
func (r *Real) data() store.UserData {
	d := r.UserData()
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

func installed(pkgs []brew.BrewPackage, data store.UserData) []Package {
	out := []Package{}
	for _, p := range pkgs {
		version := p.InstalledVersion
		if version == "" {
			version = p.Version
		}
		out = append(out, withUserData(Package{
			Name: p.Name, Cask: p.IsCask, Version: version, Description: p.Desc, Outdated: p.Outdated, Pinned: p.Pinned,
		}, data))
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

func details(p *brew.BrewPackage, data store.UserData) *Details {
	pkg := installed([]brew.BrewPackage{*p}, data)[0]
	return &Details{
		Package: pkg, Homepage: p.Homepage, License: p.License, Installed: p.Installed,
		Dependencies: p.Dependencies, Caveats: p.Caveats, Note: data.Notes[store.PkgKey(p.Name, p.IsCask)],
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
