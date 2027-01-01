package brew

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
)

// The kinds of duplicate mead looks for.
const (
	// DupTwoTaps is one name installed from two taps.
	DupTwoTaps = "two-taps"
	// DupFormulaCask is a formula and a cask with the same name or that provide
	// the same command.
	DupFormulaCask = "formula-and-cask"
	// DupManualCopy is a cask whose app also exists somewhere Homebrew doesn't manage.
	DupManualCopy = "manual-copy"
	// DupVersioned is a package and a versioned formula of it, such as node
	// and node@22, that are both linked.
	DupVersioned = "versioned-linked"
)

// DuplicateItem is one copy in a group of duplicates.
type DuplicateItem struct {
	// Kind is "formula", "cask" or "app" (a copy Homebrew doesn't manage).
	Kind string `json:"kind"`
	// Name is the package name, or the app's file name for an app.
	Name     string `json:"name"`
	FullName string `json:"fullName"`
	Tap      string `json:"tap"`
	Version  string `json:"version"`
	// Path is where an app is, empty for a package.
	Path      string `json:"path"`
	SizeBytes int64  `json:"sizeBytes"`
	Size      string `json:"size"`
	Linked    bool   `json:"linked"`
	// NeededBy are installed formulae that depend on this one.
	NeededBy []string `json:"neededBy"`
	// AppStore is set for an app that came from the Mac App Store.
	AppStore bool `json:"appStore"`
	// Removable says whether mead can take this copy away: not while another
	// package needs it.
	Removable bool `json:"removable"`
}

// DuplicateGroup is a set of copies that probably do the same job.
type DuplicateGroup struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	// Name is what the copies share: a name, a base name or an app name.
	Name string `json:"name"`
	// Commands are the commands more than one copy provides.
	Commands []string        `json:"commands"`
	Items    []DuplicateItem `json:"items"`
	// Judged is set when at least one copy can be kept by removing all the
	// others. When it isn't, mead shows the group with no action.
	Judged    bool  `json:"judged"`
	SizeBytes int64 `json:"sizeBytes"`
}

// DuplicateInput is everything the scan reads, so it can be tested without a Mac.
type DuplicateInput struct {
	Installed []BrewPackage
	// Commands are the commands each installed formula provides.
	Commands map[string][]string
	// AppDirs are the folders apps are looked for in.
	AppDirs []string
	// Cellar and Caskroom are Homebrew's folders.
	Cellar, Caskroom string
	// Size measures a folder. Nil measures it for real.
	Size func(path string) int64
	// IsAppStore says whether an app came from the Mac App Store. Nil says no.
	IsAppStore func(path string) bool
}

func (in DuplicateInput) size(path string) int64 {
	if in.Size != nil {
		return in.Size(path)
	}
	n, err := dirSize(path)
	if err != nil {
		return 0
	}
	return n
}

// BuildDuplicates finds the groups of duplicates in what is installed. It
// reads folders and measures them, and changes nothing.
func BuildDuplicates(in DuplicateInput) []DuplicateGroup {
	needed := neededBy(in.Installed)
	itemOf := func(p BrewPackage) DuplicateItem {
		kind, path := "formula", ""
		root := in.Cellar
		if p.IsCask {
			kind, root = "cask", in.Caskroom
		}
		var size int64
		if root != "" {
			size = in.size(filepath.Join(root, p.Name))
		}
		it := DuplicateItem{
			Kind: kind, Name: p.Name, FullName: p.FullName, Tap: p.Tap, Version: p.InstalledVersion,
			Path: path, SizeBytes: size, Size: humanBytes(size), Linked: p.Linked, NeededBy: []string{},
		}
		if !p.IsCask {
			it.NeededBy = needed[strings.ToLower(p.Name)]
			if it.NeededBy == nil {
				it.NeededBy = []string{}
			}
		}
		it.Removable = len(it.NeededBy) == 0
		return it
	}

	var groups []DuplicateGroup
	used := map[string]bool{} // groups by id, so a pair is not listed twice

	// The same name from two taps.
	byName := map[string][]BrewPackage{}
	var names []string
	for _, p := range in.Installed {
		key := cask(p.IsCask) + ":" + strings.ToLower(p.Name)
		if _, ok := byName[key]; !ok {
			names = append(names, key)
		}
		byName[key] = append(byName[key], p)
	}
	for _, key := range names {
		pkgs := byName[key]
		if len(pkgs) < 2 {
			continue
		}
		g := DuplicateGroup{ID: DupTwoTaps + ":" + key, Kind: DupTwoTaps, Name: pkgs[0].Name, Commands: []string{}}
		for _, p := range pkgs {
			g.Items = append(g.Items, itemOf(p))
		}
		groups = append(groups, g)
		used[g.ID] = true
	}

	// A formula and a cask with the same name or the same command.
	for _, f := range in.Installed {
		if f.IsCask {
			continue
		}
		var items []DuplicateItem
		var shared []string
		for _, c := range in.Installed {
			if !c.IsCask {
				continue
			}
			common := commonCommands(in.Commands[f.Name], caskCommands(c))
			if !strings.EqualFold(f.Name, c.Name) && len(common) == 0 {
				continue
			}
			items = append(items, itemOf(c))
			for _, cmd := range common {
				if !slices.Contains(shared, cmd) {
					shared = append(shared, cmd)
				}
			}
		}
		if len(items) == 0 {
			continue
		}
		sort.Strings(shared)
		if shared == nil {
			shared = []string{}
		}
		g := DuplicateGroup{
			ID: DupFormulaCask + ":" + strings.ToLower(f.Name), Kind: DupFormulaCask, Name: f.Name, Commands: shared,
			Items: append([]DuplicateItem{itemOf(f)}, items...),
		}
		groups = append(groups, g)
	}

	// An app Homebrew didn't put there, next to the cask's own.
	for _, c := range in.Installed {
		if !c.IsCask {
			continue
		}
		for _, appPath := range c.AppPaths {
			appName := filepath.Base(appPath)
			managed := managedApp(in.Caskroom, c.Name, appName)
			if managed == "" {
				continue
			}
			var copies []string
			for _, dir := range in.AppDirs {
				cand := filepath.Join(dir, appName)
				if _, err := os.Lstat(cand); err != nil || sameFile(cand, managed) {
					continue
				}
				if !slices.Contains(copies, cand) {
					copies = append(copies, cand)
				}
			}
			if len(copies) == 0 {
				continue
			}
			own := itemOf(c)
			own.Path = managed
			own.SizeBytes = in.size(managed)
			own.Size = humanBytes(own.SizeBytes)
			g := DuplicateGroup{
				ID: DupManualCopy + ":" + strings.ToLower(c.Name) + ":" + appName, Kind: DupManualCopy,
				Name: strings.TrimSuffix(appName, ".app"), Commands: []string{}, Items: []DuplicateItem{own},
			}
			for _, cp := range copies {
				size := in.size(cp)
				g.Items = append(g.Items, DuplicateItem{
					Kind: "app", Name: appName, FullName: appName, Path: cp, SizeBytes: size, Size: humanBytes(size),
					NeededBy: []string{}, Removable: true, AppStore: in.IsAppStore != nil && in.IsAppStore(cp),
				})
			}
			groups = append(groups, g)
		}
	}

	// A package and a versioned formula of it, both linked.
	linked := map[string][]BrewPackage{}
	var bases []string
	for _, p := range in.Installed {
		if p.IsCask || !p.Linked {
			continue
		}
		base, _, _ := strings.Cut(p.Name, "@")
		if _, ok := linked[base]; !ok {
			bases = append(bases, base)
		}
		linked[base] = append(linked[base], p)
	}
	for _, base := range bases {
		if len(linked[base]) < 2 {
			continue
		}
		g := DuplicateGroup{ID: DupVersioned + ":" + base, Kind: DupVersioned, Name: base, Commands: []string{}}
		for _, p := range linked[base] {
			g.Items = append(g.Items, itemOf(p))
		}
		groups = append(groups, g)
	}

	for i := range groups {
		g := &groups[i]
		for _, it := range g.Items {
			g.SizeBytes += it.SizeBytes
		}
		g.Judged = canKeepOne(g.Items)
	}
	sort.SliceStable(groups, func(i, j int) bool {
		if groups[i].SizeBytes != groups[j].SizeBytes {
			return groups[i].SizeBytes > groups[j].SizeBytes
		}
		return groups[i].ID < groups[j].ID
	})
	if groups == nil {
		groups = []DuplicateGroup{}
	}
	return groups
}

func cask(isCask bool) string {
	if isCask {
		return "cask"
	}
	return "formula"
}

// CanKeep says whether copy i can be kept by removing all the others.
func CanKeep(items []DuplicateItem, i int) bool {
	for j, it := range items {
		if j != i && !it.Removable {
			return false
		}
	}
	return true
}

func canKeepOne(items []DuplicateItem) bool {
	for i := range items {
		if CanKeep(items, i) {
			return true
		}
	}
	return false
}

// neededBy maps each installed formula to the installed formulae that depend on it.
func neededBy(installed []BrewPackage) map[string][]string {
	out := map[string][]string{}
	for _, p := range installed {
		if p.IsCask {
			continue
		}
		for _, d := range p.Dependencies {
			d = strings.ToLower(d[strings.LastIndex(d, "/")+1:])
			if !slices.Contains(out[d], p.Name) {
				out[d] = append(out[d], p.Name)
			}
		}
	}
	return out
}

// caskCommands are the commands a cask links into the PATH, from its binary
// artifacts.
func caskCommands(c BrewPackage) []string {
	var out []string
	for _, label := range c.Artifacts {
		if rest, ok := strings.CutPrefix(label, "Binary: "); ok {
			out = append(out, filepath.Base(rest))
		}
	}
	return out
}

func commonCommands(a, b []string) []string {
	var out []string
	for _, x := range a {
		if slices.Contains(b, x) && !slices.Contains(out, x) {
			out = append(out, x)
		}
	}
	return out
}

// managedApp is where the cask's own copy of an app is, from its Caskroom
// folder: a link to the app Homebrew moved into place, or the app itself.
func managedApp(caskroom, token, appName string) string {
	if caskroom == "" {
		return ""
	}
	versions, err := os.ReadDir(filepath.Join(caskroom, token))
	if err != nil {
		return ""
	}
	for i := len(versions) - 1; i >= 0; i-- {
		p := filepath.Join(caskroom, token, versions[i].Name(), appName)
		fi, err := os.Lstat(p)
		if err != nil {
			continue
		}
		if fi.Mode()&os.ModeSymlink != 0 {
			if target, err := filepath.EvalSymlinks(p); err == nil {
				return target
			}
			continue
		}
		return p
	}
	return ""
}

// sameFile says whether two paths are one folder, following links.
func sameFile(a, b string) bool {
	ra, err1 := filepath.EvalSymlinks(a)
	rb, err2 := filepath.EvalSymlinks(b)
	return err1 == nil && err2 == nil && ra == rb
}

// formulaCommands reads "formula:command command ..." lines for the named formulae.
func formulaCommands(list string, names map[string]bool) map[string][]string {
	out := map[string][]string{}
	for line := range strings.Lines(list) {
		name, cmds, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		name, _, _ = strings.Cut(name, "(")
		if names[name] {
			out[name] = strings.Fields(cmds)
		}
	}
	return out
}

// FindDuplicates scans what is installed for duplicates. It only reads.
func FindDuplicates(ctx context.Context, appDirs []string, isAppStore func(string) bool) ([]DuplicateGroup, error) {
	installed, err := ListInstalled(ctx)
	if err != nil {
		return nil, err
	}
	_, cellar, caskroom, err := cellarAndCaskroomPaths(ctx)
	if err != nil {
		return nil, err
	}
	names := map[string]bool{}
	for _, p := range installed {
		if !p.IsCask {
			names[p.Name] = true
		}
	}
	list, _ := executablesList(ctx)
	return BuildDuplicates(DuplicateInput{
		Installed: installed, Commands: formulaCommands(list, names), AppDirs: appDirs,
		Cellar: cellar, Caskroom: caskroom, IsAppStore: isAppStore,
	}), nil
}
