package mcpserver

import (
	"context"
	"fmt"
	"slices"

	"mead/internal/brew"
	"mead/internal/security"
	"mead/internal/store"
)

// Real answers from this Mac's Homebrew and mead's own data.
type Real struct {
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

func (r *Real) Change(ctx context.Context, action, name string, cask bool) (string, error) {
	args, err := changeArgs(action, name, cask, r.UserData().Settings.CaskAppDir)
	if err != nil {
		return "", err
	}
	return brew.RunBrew(ctx, args...)
}

// changeArgs is the brew command for a change, with the cask folder the user
// chose in mead.
func changeArgs(action, name string, cask bool, caskAppDir string) ([]string, error) {
	if !slices.Contains([]string{"install", "upgrade", "uninstall"}, action) {
		return nil, fmt.Errorf("mead can't %s", action)
	}
	if err := brew.ValidName(name); err != nil {
		return nil, err
	}
	args := []string{action}
	if cask {
		args = append(args, "--cask")
		if caskAppDir != "" && action != "uninstall" {
			args = append(args, "--appdir="+caskAppDir)
		}
	}
	return append(args, name), nil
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
