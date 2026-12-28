package cleanup

import (
	"context"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
)

// Source is where the evidence comes from. Tests replace it with fixtures.
type Source struct {
	Installed func(ctx context.Context) ([]brew.BrewPackage, error)
	Services  func(ctx context.Context) ([]brew.Service, error)
	Prefix    func(ctx context.Context) (string, error)
	// AppPath is where a cask's app is, or "".
	AppPath func(p *brew.BrewPackage) string
	// Opened is when Spotlight says an app was last opened.
	Opened func(ctx context.Context, appPath string) (time.Time, bool)
}

// Options are the user's own choices, which the package doesn't know.
type Options struct {
	// Kept says whether the package is in the user's kept Brewfile.
	Kept func(name string, isCask bool) bool
	// Favorite says whether the user starred it.
	Favorite func(name string, isCask bool) bool
	// Now is the time to judge against, or the current time.
	Now time.Time
}

// RealSource reads this Mac's Homebrew. Everything it runs only reads.
func RealSource() Source {
	return Source{
		Installed: brew.ListInstalled,
		Services:  brew.Services,
		Prefix: func(ctx context.Context) (string, error) {
			out, err := brew.RunBrew(ctx, "--prefix")
			return strings.TrimSpace(out), err
		},
		AppPath: security.ResolveCaskAppPath,
		Opened:  spotlightOpened,
	}
}

// spotlightOpened asks Spotlight when an app was last opened. mdls only reads
// Spotlight's index. It answers "(null)" for an app that was never opened.
func spotlightOpened(ctx context.Context, appPath string) (time.Time, bool) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "mdls", "-raw", "-name", "kMDItemLastUsedDate", appPath).Output()
	if err != nil {
		return time.Time{}, false
	}
	return parseSpotlightDate(string(out))
}

// parseSpotlightDate reads mdls's date, such as 2026-11-29 22:11:50 +0000.
func parseSpotlightDate(s string) (time.Time, bool) {
	s = strings.TrimSpace(s)
	if s == "" || s == "(null)" {
		return time.Time{}, false
	}
	t, err := time.Parse("2006-01-02 15:04:05 -0700", s)
	return t, err == nil
}

// Scan looks at every installed package and reports what to suggest removing.
func Scan(ctx context.Context, src Source, opts Options) (*Report, error) {
	now := opts.Now
	if now.IsZero() {
		now = time.Now()
	}
	pkgs, err := src.Installed(ctx)
	if err != nil {
		return nil, err
	}
	prefix, err := src.Prefix(ctx)
	if err != nil {
		return nil, err
	}
	// A service list that fails just means none are known.
	services := map[string]bool{}
	if src.Services != nil {
		if list, err := src.Services(ctx); err == nil {
			for _, s := range list {
				if s.Running || s.Registered {
					services[s.Name] = true
				}
			}
		}
	}

	needed := neededBy(pkgs)
	cands := make([]Candidate, len(pkgs))
	var wg sync.WaitGroup
	sem := make(chan struct{}, 8)
	var mu sync.Mutex
	spotlight := false
	for i := range pkgs {
		p := &pkgs[i]
		c := &cands[i]
		*c = Candidate{
			Name: p.Name, IsCask: p.IsCask, Desc: p.Desc, InstalledAt: p.InstalledAt,
			AsDependency: p.InstalledAsDependency, OnRequest: p.InstalledOnRequest || p.IsCask,
			Pinned: p.Pinned, HasService: !p.IsCask && services[p.Name],
		}
		if !p.IsCask {
			c.NeededBy = needed[p.Name]
		}
		if opts.Kept != nil {
			c.InBrewfile = opts.Kept(p.Name, p.IsCask)
		}
		if opts.Favorite != nil {
			c.Favorite = opts.Favorite(p.Name, p.IsCask)
		}
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer func() { <-sem; wg.Done() }()
			if p.IsCask {
				var found bool
				c.HasEvidence, c.LastUsed, c.LastUsedSource, found = caskEvidence(ctx, src, p)
				if found {
					mu.Lock()
					spotlight = true
					mu.Unlock()
				}
				return
			}
			c.HasEvidence, c.LastUsed = formulaEvidence(prefix, p.Name)
			if c.HasEvidence {
				c.LastUsedSource = SourceBinary
			}
		}()
	}
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	size := func(c Candidate) int64 { return packageSize(src, prefix, pkgs, c) }
	suggestions, excluded := Suggest(cands, now, size, brew.HumanBytes)
	r := &Report{
		Suggestions: suggestions, Excluded: excluded, Checked: len(pkgs),
		Spotlight: spotlight, GeneratedAt: now.Unix(),
	}
	for _, s := range suggestions {
		r.TotalBytes += s.SizeBytes
	}
	r.TotalHuman = brew.HumanBytes(r.TotalBytes)
	for _, c := range cands {
		if !c.HasEvidence {
			r.NoEvidence++
		}
	}
	return r, nil
}

// neededBy maps each installed formula to the installed packages that depend
// on it.
func neededBy(pkgs []brew.BrewPackage) map[string][]string {
	out := map[string][]string{}
	for _, p := range pkgs {
		seen := map[string]bool{}
		for _, d := range p.Dependencies {
			if d == p.Name || seen[d] {
				continue
			}
			seen[d] = true
			out[d] = append(out[d], p.Name)
		}
	}
	return out
}

// formulaEvidence is the latest access time of a formula's programs (bin and
// sbin), across the versions kept. ok is false when it has none, such as a
// library.
func formulaEvidence(prefix, name string) (ok bool, last time.Time) {
	versions, err := os.ReadDir(filepath.Join(prefix, "Cellar", name))
	if err != nil {
		return false, time.Time{}
	}
	for _, v := range versions {
		for _, d := range []string{"bin", "sbin"} {
			files, err := os.ReadDir(filepath.Join(prefix, "Cellar", name, v.Name(), d))
			if err != nil {
				continue
			}
			for _, f := range files {
				// A link into another package says nothing about this one.
				info, err := f.Info()
				if err != nil || !info.Mode().IsRegular() {
					continue
				}
				ok = true
				if at, found := accessTime(info); found && at.After(last) {
					last = at
				}
			}
		}
	}
	return ok, last
}

// caskEvidence is when an app was last opened: Spotlight's date, or the
// access time of its executable if that's later or Spotlight doesn't know.
// spotlight says whether Spotlight knew.
func caskEvidence(ctx context.Context, src Source, p *brew.BrewPackage) (ok bool, last time.Time, source string, spotlight bool) {
	app := ""
	if src.AppPath != nil {
		app = src.AppPath(p)
	}
	if app == "" {
		return false, time.Time{}, "", false
	}
	if src.Opened != nil {
		if t, found := src.Opened(ctx, app); found {
			last, source, spotlight = t, SourceSpotlight, true
		}
	}
	files, _ := os.ReadDir(filepath.Join(app, "Contents", "MacOS"))
	for _, f := range files {
		info, err := f.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		if at, found := accessTime(info); found && at.After(last) {
			last, source = at, SourceApp
		}
	}
	return true, last, source, spotlight
}

// packageSize is what removing a package frees: its own folder in the Cellar
// or Caskroom, plus a cask's app, which lives outside the Caskroom.
func packageSize(src Source, prefix string, pkgs []brew.BrewPackage, c Candidate) int64 {
	if !c.IsCask {
		return dirSize(filepath.Join(prefix, "Cellar", c.Name))
	}
	total := dirSize(filepath.Join(prefix, "Caskroom", c.Name))
	for i := range pkgs {
		if pkgs[i].IsCask && pkgs[i].Name == c.Name && src.AppPath != nil {
			if app := src.AppPath(&pkgs[i]); app != "" && !strings.HasPrefix(app, prefix) {
				total += dirSize(app)
			}
		}
	}
	return total
}

// dirSize adds up the files under a folder, without following links. What it
// can't read counts as nothing, so a size is a little low rather than wrong.
func dirSize(root string) int64 {
	var total int64
	_ = filepath.WalkDir(root, func(_ string, d fs.DirEntry, err error) error {
		if err == nil && d.Type().IsRegular() {
			if info, err := d.Info(); err == nil {
				total += info.Size()
			}
		}
		return nil
	})
	return total
}
