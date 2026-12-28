package mcpserver

import (
	"fmt"
	"path"
	"slices"
	"time"

	"mead/internal/brew"
	"mead/internal/store"
)

// Change is something that happened to a package.
type Change struct {
	Time   string `json:"time"`
	Action string `json:"action"`
	Name   string `json:"name"`
	Cask   bool   `json:"cask,omitempty"`
	// Version is the one installed now, for a package that's still installed.
	Version string `json:"version,omitempty"`
	// Dependency means it came with another package.
	Dependency bool `json:"dependency,omitempty"`
	Failed     bool `json:"failed,omitempty"`
	// AskedBy is the AI assistant that asked for it, if one did.
	AskedBy string `json:"askedBy,omitempty"`
}

// ServiceState is a background service from Homebrew. It leaves out the
// command it runs, which can hold passwords.
type ServiceState struct {
	Name    string `json:"name"`
	Status  string `json:"status"`
	Running bool   `json:"running"`
	// ExitCode is how it last ended, if Homebrew knows.
	ExitCode      *int `json:"exitCode,omitempty"`
	StartsAtLogin bool `json:"startsAtLogin"`
}

// installedOrUpgraded is the action for an install date mead has no record
// of, such as one from Terminal. Homebrew doesn't keep which it was.
const installedOrUpgraded = "installed or upgraded"

const (
	defaultDays = 7
	maxDays     = 90
)

// window turns the days an assistant asked for, ending at the start of the
// day before (a date such as 2026-12-15) or now, into a time range.
func window(days int, before string, now time.Time) (since, until time.Time, err error) {
	if days == 0 {
		days = defaultDays
	}
	if days < 0 || days > maxDays {
		return since, until, fmt.Errorf("give days from 1 to %d", maxDays)
	}
	until = now
	if before != "" {
		if until, err = time.ParseInLocation(time.DateOnly, before, now.Location()); err != nil {
			return since, until, fmt.Errorf("give before as a date such as %s", now.Format(time.DateOnly))
		}
	}
	return until.AddDate(0, 0, -days), until, nil
}

// sameInstall is how long after Homebrew's install date mead's record of the
// same job can come. mead writes it when the whole job ends.
const sameInstall = time.Hour

// recentChanges joins Homebrew's install dates, which include what was done in
// Terminal, with mead's History, which includes removals and failures.
// Newest first.
func recentChanges(pkgs []brew.BrewPackage, history []store.HistoryEntry, since, until time.Time) []Change {
	type record struct {
		at    time.Time
		entry store.HistoryEntry
		used  bool
	}
	records := []*record{}
	for _, h := range history {
		if at, err := time.Parse(time.RFC3339, h.Time); err == nil && !at.Before(since) && at.Before(until) {
			records = append(records, &record{at: at, entry: h})
		}
	}
	type dated struct {
		at time.Time
		c  Change
	}
	all := []dated{}
	for _, p := range pkgs {
		at := time.Unix(p.InstalledAt, 0)
		if p.InstalledAt == 0 || at.Before(since) || !at.Before(until) {
			continue
		}
		c := Change{Action: installedOrUpgraded, Name: p.Name, Cask: p.IsCask, Version: p.InstalledVersion, Dependency: !p.IsCask && !p.InstalledOnRequest}
		for _, r := range records {
			// History can have the tap in the name, as user/tap/name.
			gap := r.at.Sub(at)
			if r.used || !r.entry.Success || path.Base(r.entry.Name) != p.Name || r.entry.IsCask != p.IsCask || gap < -time.Second || gap > sameInstall {
				continue
			}
			if slices.Contains([]string{"install", "upgrade", "reinstall"}, r.entry.Action) {
				r.used = true
				c.Action, c.AskedBy = r.entry.Action, r.entry.Via
				break
			}
		}
		all = append(all, dated{at, c})
	}
	for _, r := range records {
		if !r.used {
			all = append(all, dated{r.at, Change{Action: r.entry.Action, Name: r.entry.Name, Cask: r.entry.IsCask, Failed: !r.entry.Success, AskedBy: r.entry.Via}})
		}
	}
	slices.SortStableFunc(all, func(a, b dated) int { return b.at.Compare(a.at) })
	out := []Change{}
	for _, d := range all {
		d.c.Time = d.at.Local().Format(time.RFC3339)
		out = append(out, d.c)
	}
	return out
}

func serviceStates(services []brew.Service) []ServiceState {
	out := []ServiceState{}
	for _, s := range services {
		out = append(out, ServiceState{Name: s.Name, Status: s.Status, Running: s.Running, ExitCode: s.ExitCode, StartsAtLogin: s.Registered})
	}
	return out
}

// brokePrompt is the ready-made "What broke?" prompt.
const brokePrompt = `Something on this Mac stopped working. Find out whether a Homebrew change caused it, using mead.

1. If I haven't said what's wrong, ask me for the command, app or error message first.
2. Use mead's list_recent_changes, find_broken_packages and list_services. Use run_doctor as well if Homebrew itself is misbehaving, and check_setup if the problem is a permission error, a command that isn't found or the wrong version of a tool running. If one isn't available, carry on without it.
3. If list_snapshots is available, call diff_snapshot for the newest snapshot from before the problem started: it shows what was added, removed and updated since, including taps and casks. Compare what you found with the problem. A change is only a suspect if it came before the problem started and has something to do with it, directly or as a dependency (package_info lists those).
4. Tell me the likely cause and what points to it. If nothing fits, say so, and don't blame the latest upgrade by default.
5. Suggest the smallest fix and wait for my answer. mead asks me to approve every change. For packages missing a library, that's one reinstall with all of them in "packages". For a service that stopped, it's restart_service. If I haven't allowed the tool, tell me what to turn on in mead's Settings, under AI assistants.`
