package installpreview

import (
	"context"
	"slices"

	"mead/internal/brew"
	"mead/internal/security"
)

const maxVulnIDs = 5

const casksNotScanned = "brew vulns checks formulae only"

// pendingVulns is an item's vulnerabilities before they've been checked.
func pendingVulns(it Item) Vulns {
	switch {
	case it.Error != "":
		return Vulns{State: VulnsUnknown, Reason: it.Error}
	case it.AlreadyInstalled:
		return Vulns{State: VulnsUnknown, Reason: "it's installed already"}
	case it.IsCask:
		return Vulns{State: VulnsUnknown, Reason: casksNotScanned}
	}
	return Vulns{State: VulnsPending}
}

// fillVulns checks the items that are still pending.
func (p *Previewer) fillVulns(ctx context.Context, items []Item) {
	var names []string
	for _, it := range items {
		if it.Vulns.State == VulnsPending {
			names = append(names, queryName(it))
		}
	}
	found := p.CheckVulns(ctx, names)
	for i := range items {
		if items[i].Vulns.State == VulnsPending {
			items[i].Vulns = found[queryName(items[i])]
		}
	}
}

// queryName is what `brew vulns` is asked about: a tap's formula by its
// full name.
func queryName(it Item) string {
	if it.FullName != "" {
		return it.FullName
	}
	return it.Name
}

// CheckVulns asks `brew vulns` (OSV.dev) about formulae, which needn't be
// installed. The answer has one entry for each name asked about.
func (p *Previewer) CheckVulns(ctx context.Context, names []string) map[string]Vulns {
	out := map[string]Vulns{}
	if len(names) == 0 {
		return out
	}
	var pkgs []brew.BrewPackage
	for _, n := range names {
		// A name that starts with a dash would be read as an option.
		if err := brew.ValidName(n); err != nil {
			out[n] = Vulns{State: VulnsUnknown, Reason: err.Error()}
			continue
		}
		pkgs = append(pkgs, brew.BrewPackage{Name: n, FullName: n, Installed: true, InstalledVersion: "latest"})
	}
	if len(pkgs) == 0 {
		return out
	}
	results, err := p.Scan(ctx, pkgs)
	if err != nil {
		for _, n := range names {
			out[n] = Vulns{State: VulnsUnknown, Reason: err.Error()}
		}
		return out
	}
	for _, r := range results {
		out[r.Name] = vulnsFrom(r)
	}
	for _, n := range names {
		if _, ok := out[n]; !ok {
			out[n] = Vulns{State: VulnsUnknown, Reason: "brew vulns didn't answer for it"}
		}
	}
	return out
}

func vulnsFrom(r security.VulnResult) Vulns {
	switch {
	case r.Error != "":
		return Vulns{State: VulnsUnknown, Reason: r.Error}
	case r.Skipped:
		return Vulns{State: VulnsUnknown, Reason: "brew vulns has no source address for it to check"}
	}
	v := Vulns{State: VulnsChecked, Open: len(r.Open), Patched: len(r.Patched)}
	rank := []security.VulnSeverity{security.VulnSeverityCritical, security.VulnSeverityHigh, security.VulnSeverityMedium, security.VulnSeverityLow, security.VulnSeverityUnknown}
	worst := len(rank)
	for _, o := range r.Open {
		if len(v.IDs) < maxVulnIDs {
			v.IDs = append(v.IDs, o.ID)
		}
		if i := slices.Index(rank, o.Severity); i >= 0 && i < worst {
			worst = i
		}
	}
	if worst < len(rank) {
		v.Highest = string(rank[worst])
	}
	return v
}
