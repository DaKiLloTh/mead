package installpreview

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
)

// MaxTargets is how many packages one preview takes.
const MaxTargets = 10

// lookupConcurrency is how many size lookups run at once.
const lookupConcurrency = 6

// Previewer works out previews. Everything it needs from outside is a field,
// so tests can replace it. Make one with New.
type Previewer struct {
	// Brew runs a read-only brew command and returns what it printed.
	Brew func(ctx context.Context, args ...string) (string, error)
	// Plan asks brew what installing would add.
	Plan func(ctx context.Context, formulae, casks []string) (brew.InstallPlan, error)
	// Scan checks formulae for known vulnerabilities.
	Scan func(ctx context.Context, pkgs []brew.BrewPackage) ([]security.VulnResult, error)
	// Client makes mead's own requests, for sizes.
	Client *http.Client
	// Lookups says whether mead may make its own requests. When it's
	// false, sizes only come from brew.
	Lookups func() bool
	// RegistryHosts are the container registries that take Homebrew's
	// anonymous token, and answer a bottle's manifest.
	RegistryHosts []string

	mu    sync.Mutex
	tags  []string
	cache map[string]cached
	now   func() time.Time
}

type cached struct {
	at    time.Time
	value any
}

// New is a Previewer that asks this Mac's Homebrew and the internet.
func New(lookups func() bool) *Previewer {
	return &Previewer{
		Brew:          brew.RunBrew,
		Plan:          brew.PlanInstall,
		Scan:          security.ScanVulnerabilities,
		Client:        &http.Client{Timeout: 8 * time.Second},
		Lookups:       lookups,
		RegistryHosts: []string{"ghcr.io"},
	}
}

func (p *Previewer) lookupsOn() bool { return p.Lookups == nil || p.Lookups() }

func (p *Previewer) clock() time.Time {
	if p.now != nil {
		return p.now()
	}
	return time.Now()
}

func (p *Previewer) get(key string, ttl time.Duration) (any, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	c, ok := p.cache[key]
	if !ok || (ttl > 0 && p.clock().Sub(c.at) > ttl) {
		return nil, false
	}
	return c.value, true
}

func (p *Previewer) put(key string, v any) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.cache == nil {
		p.cache = map[string]cached{}
	}
	p.cache[key] = cached{at: p.clock(), value: v}
}

// Options change what a preview looks up.
type Options struct {
	// Vulns also checks formulae for known vulnerabilities. Without it they
	// are left "pending", for Vulns to fill in.
	Vulns bool
}

// Preview works out what installing the targets would do. It installs
// nothing. Some lookups can fail without failing the preview: those parts are
// reported as unknown, with the reason.
func (p *Previewer) Preview(ctx context.Context, targets []Target, opts Options) (*Preview, error) {
	targets, err := cleanTargets(targets)
	if err != nil {
		return nil, err
	}
	var requestedFormulae, requestedCasks []string
	for _, t := range targets {
		if t.IsCask {
			requestedCasks = append(requestedCasks, t.Name)
		} else {
			requestedFormulae = append(requestedFormulae, t.Name)
		}
	}

	// What's asked for can be read while brew works out what comes along.
	var (
		wg        sync.WaitGroup
		plan      brew.InstallPlan
		planErr   error
		formulae  = map[string]*formulaInfo{}
		casks     = map[string]*caskInfo{}
		trust     trustList
		trustErr  error
		requested sync.Mutex
	)
	wg.Add(4)
	go func() {
		defer wg.Done()
		plan, planErr = p.Plan(ctx, requestedFormulae, requestedCasks)
	}()
	go func() {
		defer wg.Done()
		f, c := p.loadInfo(ctx, requestedFormulae, requestedCasks)
		requested.Lock()
		defer requested.Unlock()
		maps(formulae, f)
		mapsCask(casks, c)
	}()
	go func() {
		defer wg.Done()
		trust, trustErr = p.loadTrust(ctx)
	}()
	var (
		tags    []string
		tagsErr error
	)
	go func() {
		defer wg.Done()
		tags, tagsErr = p.bottleTags(ctx)
	}()
	wg.Wait()
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	out := &Preview{Items: []Item{}, LookupsOff: !p.lookupsOn()}
	var planned []brew.PlannedInstall
	if planErr != nil {
		out.PlanReason = planErr.Error()
	} else {
		planned = plan.Packages
	}

	// Dependencies brew found that weren't asked for.
	var depFormulae []string
	for _, pl := range planned {
		if !isTarget(targets, pl) && !slices.Contains(depFormulae, pl.Name) {
			depFormulae = append(depFormulae, pl.Name)
		}
	}
	if len(depFormulae) > 0 {
		f, c := p.loadInfo(ctx, nil, nil, depFormulae...)
		maps(formulae, f)
		mapsCask(casks, c)
	}

	items := []Item{}
	for _, t := range targets {
		pl, inPlan := findPlanned(planned, t)
		it := Item{Name: t.Name, IsCask: t.IsCask, Requested: true}
		if !inPlan && planErr == nil {
			it.AlreadyInstalled = true
		}
		items = append(items, p.baseItem(it, pl, formulae, casks))
	}
	for _, pl := range planned {
		if isTarget(targets, pl) {
			continue
		}
		it := Item{Name: pl.Name, IsCask: pl.IsCask}
		items = append(items, p.baseItem(it, pl, formulae, casks))
	}

	// Sizes and attestations, a few at a time.
	sem := make(chan struct{}, lookupConcurrency)
	var lw sync.WaitGroup
	for i := range items {
		lw.Add(1)
		sem <- struct{}{}
		go func() {
			defer lw.Done()
			defer func() { <-sem }()
			it := &items[i]
			pl, _ := findPlanned(planned, Target{Name: it.Name, IsCask: it.IsCask})
			if it.AlreadyInstalled || it.Error != "" {
				it.Download, it.Disk = unknown("already installed"), unknown("already installed")
				it.Attestation = Attestation{State: AttestationUnknown, Reason: "already installed"}
				return
			}
			if it.IsCask {
				p.caskSizes(ctx, it, casks[it.Name], pl)
			} else {
				p.formulaSizes(ctx, it, formulae[it.Name], pl, tags, tagsErr)
			}
		}()
	}
	lw.Wait()
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	for i := range items {
		items[i].Trust = trustFor(items[i], trust, trustErr)
		items[i].Vulns = pendingVulns(items[i])
	}
	if opts.Vulns {
		p.fillVulns(ctx, items)
	}
	out.Items = items
	out.Download = total(items, func(it Item) Bytes { return it.Download })
	out.OnDisk = total(items, func(it Item) Bytes { return it.Disk })
	return out, nil
}

func maps(dst, src map[string]*formulaInfo) {
	for k, v := range src {
		dst[k] = v
	}
}

func mapsCask(dst, src map[string]*caskInfo) {
	for k, v := range src {
		dst[k] = v
	}
}

// cleanTargets checks and de-duplicates what was asked for.
func cleanTargets(in []Target) ([]Target, error) {
	var out []Target
	for _, t := range in {
		t.Name = strings.TrimSpace(t.Name)
		if err := brew.ValidName(t.Name); err != nil {
			return nil, err
		}
		if !slices.Contains(out, t) {
			out = append(out, t)
		}
	}
	switch {
	case len(out) == 0:
		return nil, errors.New("give at least one package to preview")
	case len(out) > MaxTargets:
		return nil, fmt.Errorf("that's %d packages. Preview up to %d at a time", len(out), MaxTargets)
	}
	return out, nil
}

// short is a package's last name part: tap/name is name.
func short(name string) string { return name[strings.LastIndex(name, "/")+1:] }

func sameName(a, b string) bool { return a == b || short(a) == short(b) }

func isTarget(targets []Target, pl brew.PlannedInstall) bool {
	for _, t := range targets {
		if t.IsCask == pl.IsCask && !pl.Dependency && sameName(t.Name, pl.Name) {
			return true
		}
	}
	return false
}

func findPlanned(planned []brew.PlannedInstall, t Target) (brew.PlannedInstall, bool) {
	for _, pl := range planned {
		if pl.IsCask == t.IsCask && sameName(pl.Name, t.Name) {
			return pl, true
		}
	}
	return brew.PlannedInstall{}, false
}

// baseItem fills in what brew's formula or cask data says.
func (p *Previewer) baseItem(it Item, pl brew.PlannedInstall, formulae map[string]*formulaInfo, casks map[string]*caskInfo) Item {
	it.Version = pl.Version
	if it.IsCask {
		c := casks[it.Name]
		if c == nil {
			c = casks[short(it.Name)]
		}
		if c == nil {
			it.Error = "Homebrew has no information about this cask"
			return it
		}
		it.Name, it.FullName, it.Tap = c.Token, c.FullToken, c.Tap
		if c.Version != "" {
			it.Version = c.Version
		}
		it.Deprecated, it.Disabled = c.Deprecated, c.Disabled
		it.AdminReason = c.adminReason()
		it.NeedsAdmin = it.AdminReason != ""
		return it
	}
	f := formulae[it.Name]
	if f == nil {
		f = formulae[short(it.Name)]
	}
	if f == nil {
		it.Error = "Homebrew has no information about this formula"
		return it
	}
	it.Name, it.FullName, it.Tap = f.Name, f.FullName, f.Tap
	it.Version = f.pkgVersion()
	it.Deprecated, it.Disabled = f.Deprecated, f.Disabled
	it.HasHead = f.Versions.Head != nil
	return it
}

// loadInfo reads `brew info` for formulae and casks, keyed by every name each
// goes by. Names in either are looked up without saying which kind they are.
func (p *Previewer) loadInfo(ctx context.Context, formulae, casks []string, either ...string) (map[string]*formulaInfo, map[string]*caskInfo) {
	fm, cm := map[string]*formulaInfo{}, map[string]*caskInfo{}
	type call struct {
		flag  string
		names []string
	}
	calls := []call{{"--formula", formulae}, {"--cask", casks}, {"", either}}
	for _, c := range calls {
		if len(c.names) == 0 {
			continue
		}
		fs, cs, err := p.info(ctx, c.flag, c.names)
		if err != nil && len(c.names) > 1 {
			// One name brew can't read spoils the batch, so ask one by one.
			for _, n := range c.names {
				if f1, c1, err1 := p.info(ctx, c.flag, []string{n}); err1 == nil {
					fs, cs = append(fs, f1...), append(cs, c1...)
				}
			}
		}
		for _, f := range fs {
			f := f
			for _, n := range f.names() {
				if _, taken := fm[n]; !taken {
					fm[n] = &f
				}
			}
		}
		for _, k := range cs {
			k := k
			for _, n := range k.names() {
				if _, taken := cm[n]; !taken {
					cm[n] = &k
				}
			}
		}
	}
	// A name that's both a formula and a cask means the formula, unless the
	// caller asked for the cask by flag.
	if len(either) > 0 {
		for _, n := range either {
			if _, ok := fm[n]; ok {
				delete(cm, n)
			}
		}
	}
	return fm, cm
}

func (p *Previewer) info(ctx context.Context, flag string, names []string) ([]formulaInfo, []caskInfo, error) {
	args := []string{"info", "--json=v2"}
	if flag != "" {
		args = append(args, flag)
	}
	out, err := p.Brew(ctx, append(args, names...)...)
	if err != nil {
		return nil, nil, err
	}
	var raw struct {
		Formulae []formulaInfo `json:"formulae"`
		Casks    []caskInfo    `json:"casks"`
	}
	if err := json.Unmarshal([]byte(out), &raw); err != nil {
		return nil, nil, fmt.Errorf("reading brew info: %w", err)
	}
	return raw.Formulae, raw.Casks, nil
}
