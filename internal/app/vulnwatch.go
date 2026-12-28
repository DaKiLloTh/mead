package app

import (
	"context"
	"log"
	"strconv"
	"strings"
	"time"

	"mead/internal/brew"
	"mead/internal/security"
	"mead/internal/store"
	"mead/internal/vulnwatch"
)

const (
	// vulnTick is how often mead looks at whether a check is due. The interval
	// the user chose is kept in the store, so a restart doesn't skip or repeat one.
	vulnTick = time.Hour
	// vulnFirstCheck is how long after start the first look is, so a check that
	// came due while mead was off happens soon after it starts.
	vulnFirstCheck = time.Minute
	// vulnTimeout covers the OSV lookups for everything installed.
	vulnTimeout = 10 * time.Minute

	// vulnNotificationPrefix starts the ID of the notification about one
	// package. The rest is its name.
	vulnNotificationPrefix = "vuln:"
	// vulnsNotification is the ID of the one about several packages.
	vulnsNotification = "vulns"
)

// vulnWatcher is the check, built from mead's own data.
func (a *App) vulnWatcher() *vulnwatch.Watcher {
	return &vulnwatch.Watcher{
		Settings:  a.store.VulnWatch,
		Installed: brew.ListInstalled,
		Scan:      security.ScanVulnerabilities,
		Note:      a.store.NoteAdvisories,
		Checked:   a.store.NoteVulnChecked,
		Away:      a.notify.away,
		Now:       time.Now,
	}
}

// watchVulnerabilities checks for new vulnerabilities on the schedule from
// Settings, whether mead's window is open or not. It does nothing while the
// switch is off.
func (a *App) watchVulnerabilities(ctx context.Context, w *vulnwatch.Watcher, tick <-chan time.Time) {
	first := time.After(vulnFirstCheck)
	for {
		select {
		case <-ctx.Done():
			return
		case <-first:
		case <-tick:
		}
		a.checkVulnerabilities(ctx, w)
	}
}

func (a *App) checkVulnerabilities(ctx context.Context, w *vulnwatch.Watcher) {
	if !w.Due() {
		return
	}
	ctx, cancel := context.WithTimeout(ctx, vulnTimeout)
	defer cancel()
	found, _, err := w.Check(ctx)
	if err != nil {
		log.Printf("vulnerability watch: %v", err)
	}
	if len(found) == 0 {
		return
	}
	a.menuBar.addVulns(len(found))
	id, title, body := a.vulnMessage(found)
	if err := a.notify.show(id, title, body); err != nil {
		log.Printf("vulnerability watch: notifying: %v", err)
	}
}

func (a *App) vulnMessage(found []vulnwatch.Finding) (id, title, body string) {
	labels := englishLabels
	if a.menuBar != nil {
		a.menuBar.mu.Lock()
		labels = a.menuBar.labels
		a.menuBar.mu.Unlock()
	}
	return vulnMessage(labels, found)
}

// vulnMessage is the notification for what a check found: the package and its
// severity when there's one, a count when there are several.
func vulnMessage(l MenuBarLabels, found []vulnwatch.Finding) (id, title, body string) {
	severity := func(s security.VulnSeverity) string {
		if word := l.VulnSeverity[string(s)]; word != "" {
			return word
		}
		return englishLabels.VulnSeverity[string(s)]
	}
	if len(found) == 1 {
		f := found[0]
		body = strings.NewReplacer("{severity}", severity(f.Severity), "{ids}", listNames(f.IDs)).Replace(l.VulnBody)
		return vulnNotificationPrefix + f.Name, strings.ReplaceAll(l.VulnTitle, "{name}", f.Name), body
	}
	names := make([]string, len(found))
	for i, f := range found {
		names[i] = f.Name
	}
	return vulnsNotification, strings.ReplaceAll(l.VulnTitleMany, "{number}", strconv.Itoa(len(found))), listNames(names)
}

// vulnCommand is what the page runs to open Security on a package.
func vulnCommand(name string) string { return "security:" + name }

// VulnWatchSettings is the vulnerability watch as Settings shows it.
type VulnWatchSettings struct {
	On bool `json:"on"`
	// Hours is how often it checks.
	Hours int `json:"hours"`
	// Choices are the intervals Settings offers, in hours.
	Choices []int `json:"choices"`
}

// VulnWatch says whether the vulnerability watch is on and how often it checks.
func (a *App) VulnWatch() VulnWatchSettings {
	on, hours, _ := a.store.VulnWatch()
	return VulnWatchSettings{On: on, Hours: hours, Choices: store.VulnWatchChoices}
}

// SetVulnWatch turns the vulnerability watch on or off and sets how often it
// checks, in hours. It only ever tells the user: nothing is upgraded.
func (a *App) SetVulnWatch(on bool, hours int) error {
	if err := a.store.SetVulnWatch(on, hours); err != nil {
		return err
	}
	if !on {
		a.menuBar.setVulns(0)
	}
	return nil
}

// ClearVulnAlerts clears the menu bar badge for new vulnerabilities. The
// Security page calls it once the user is looking at its results.
func (a *App) ClearVulnAlerts() {
	a.menuBar.setVulns(0)
}
