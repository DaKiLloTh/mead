package app

import (
	"context"
	_ "embed"
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/brew"
	"mead/internal/menubar"
	"mead/internal/menus"
	"mead/internal/toolbar"
)

// mead's mug in one color, so macOS tints it to match the menu bar. The sources
// and render commands are in menubaricon/*.svg.
var (
	//go:embed menubaricon/idle.png
	iconIdle []byte
	//go:embed menubaricon/alert.png
	iconAlert []byte
)

const (
	checkInterval = time.Hour
	// checkTimeout covers a `brew update`, which fetches over the network.
	checkTimeout = 5 * time.Minute
)

// MenuBarLabels is the menu bar item's text. The page sends it, because that's
// where the translations are, and it's kept for when mead starts without a page.
type MenuBarLabels struct {
	// Available has {number} where the count goes.
	Available   string `json:"available"`
	UpToDate    string `json:"upToDate"`
	Checking    string `json:"checking"`
	CheckFailed string `json:"checkFailed"`
	UpgradeAll  string `json:"upgradeAll"`
	Open        string `json:"open"`
	Quit        string `json:"quit"`
}

var englishLabels = MenuBarLabels{
	Available:   "Updates available: {number}",
	UpToDate:    "Everything is up to date.",
	Checking:    "Checking for updates…",
	CheckFailed: "Couldn't check for updates",
	UpgradeAll:  "Upgrade all",
	Open:        "Open mead",
	Quit:        "Quit mead",
}

func (l MenuBarLabels) available(count int) string {
	return strings.ReplaceAll(l.Available, "{number}", strconv.Itoa(count))
}

// menuBarState is what the menu bar item knows. The last good count is kept when
// a check fails.
type menuBarState struct {
	count    int
	checked  bool
	checking bool
	failed   bool
}

// menuBarView is what the item shows.
type menuBarView struct {
	alert bool // the mug with an exclamation mark
	badge string
	items []menus.Item
}

// IDs of the item's menu entries.
const (
	menuOpen       = "open"
	menuUpgradeAll = "upgradeAll"
	menuQuit       = "quit"
)

func (s menuBarState) view(l MenuBarLabels) menuBarView {
	var header string
	switch {
	case s.checked && s.count > 0:
		header = l.available(s.count)
	case s.checked:
		header = l.UpToDate
	case s.failed:
		header = l.CheckFailed
	default:
		header = l.Checking
	}
	waiting := s.checked && s.count > 0
	v := menuBarView{alert: waiting, items: []menus.Item{{Label: header, Disabled: true}}}
	if waiting {
		v.badge = strconv.Itoa(s.count)
	}
	if s.checked && s.failed {
		v.items = append(v.items, menus.Item{Label: l.CheckFailed, Disabled: true})
	}
	v.items = append(v.items,
		menus.Item{Separator: true},
		menus.Item{ID: menuUpgradeAll, Label: l.UpgradeAll, Disabled: !waiting || s.checking},
		menus.Item{ID: menuOpen, Label: l.Open},
		menus.Item{Separator: true},
		menus.Item{ID: menuQuit, Label: l.Quit},
	)
	return v
}

// menuBar is the item in the Mac menu bar.
type menuBar struct {
	mu     sync.Mutex
	on     bool
	state  menuBarState
	labels MenuBarLabels
	// labelsFile keeps the labels between runs.
	labelsFile string
	// known holds the updates the user has been shown, in mead or in a
	// notification, so they're only told about new ones.
	known []string
	// show draws the item, and hide removes it. Fields so tests can replace them.
	show func(menuBarView)
	hide func()
}

func newMenuBar(labelsFile string, clicked func(id string)) *menuBar {
	t := &tray{clicked: clicked}
	b := &menuBar{labels: englishLabels, labelsFile: labelsFile, show: t.show, hide: t.hide}
	if saved, err := os.ReadFile(labelsFile); err == nil {
		// Over the English ones, which fill in any this version added.
		_ = json.Unmarshal(saved, &b.labels)
	}
	return b
}

func menuBarLabelsFile() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "mead", "menubar-labels.json")
}

// change updates the item and redraws it.
func (b *menuBar) change(f func(b *menuBar)) {
	b.mu.Lock()
	defer b.mu.Unlock()
	was := b.on
	f(b)
	switch {
	case b.on:
		b.show(b.state.view(b.labels))
	case was:
		b.hide()
	}
}

func (b *menuBar) isOn() bool {
	if b == nil {
		return false
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.on
}

// setUpdates shows the updates a check found, and returns the ones the user
// hasn't been shown before.
func (b *menuBar) setUpdates(names []string) (news []string) {
	b.change(func(b *menuBar) {
		for _, name := range names {
			if !slices.Contains(b.known, name) {
				news = append(news, name)
			}
		}
		b.known = names
		b.state.count, b.state.checked, b.state.failed = len(names), true, false
	})
	return news
}

// tray draws the menu bar item with Wails.
type tray struct {
	clicked func(id string)
	item    *application.SystemTray
	menu    *application.Menu
	alert   bool
}

func (t *tray) show(v menuBarView) {
	if t.item == nil {
		t.item = application.Get().SystemTray.New()
		t.menu = application.NewMenu()
		t.alert = !v.alert // so the icon is set below
	}
	if t.alert != v.alert {
		t.alert = v.alert
		icon := iconIdle
		if v.alert {
			icon = iconAlert
		}
		t.item.SetTemplateIcon(icon)
	}
	t.item.SetLabel(v.badge)
	t.item.SetTooltip("mead: " + v.items[0].Label)
	menus.Fill(t.menu, v.items, t.clicked)
	t.item.SetMenu(t.menu)
}

func (t *tray) hide() {
	t.item.Destroy()
	t.item = nil
}

// menuBarAgent manages starting at login. Only a released mead running from its
// app bundle can have the menu bar item.
func menuBarAgent() (*menubar.Agent, error) {
	executable, err := os.Executable()
	if err != nil {
		return nil, err
	}
	if _, err := deriveBundlePath(executable); err != nil || Version == "dev" || !toolbar.Available {
		executable = ""
	}
	return menubar.NewAgent(executable)
}

// startMenuBar shows the item if it's on, and keeps its count current while
// mead's window is closed.
func (a *App) startMenuBar(ctx context.Context) {
	a.menuBar = newMenuBar(menuBarLabelsFile(), a.menuBarClicked)
	agent, err := menuBarAgent()
	if err != nil {
		log.Printf("menu bar: %v", err)
		return
	}
	if err := agent.Start(); err != nil {
		log.Printf("menu bar: %v", err)
	}
	status := agent.Status()
	if !status.Available {
		return
	}
	a.menuBar.change(func(b *menuBar) { b.on = status.Enabled })
	go a.watchUpdates(ctx, time.Tick(checkInterval))
}

// MenuBarStatus reports whether this build can have the menu bar item, and
// whether it's on.
func (a *App) MenuBarStatus() menubar.Status {
	agent, err := menuBarAgent()
	if err != nil {
		return menubar.Status{}
	}
	return agent.Status()
}

// SetMenuBarEnabled shows the menu bar item, now and at every login, or removes
// it. Only called from the toggle in Settings.
func (a *App) SetMenuBarEnabled(on bool) error {
	agent, err := menuBarAgent()
	if err != nil {
		return err
	}
	if err := agent.SetEnabled(on); err != nil {
		return err
	}
	a.menuBar.change(func(b *menuBar) { b.on = on })
	return nil
}

// SetMenuBarLabels gives the menu bar item its text in the user's language.
func (a *App) SetMenuBarLabels(labels MenuBarLabels) error {
	a.menuBar.change(func(b *menuBar) { b.labels = labels })
	raw, err := json.Marshal(labels)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(a.menuBar.labelsFile), 0o755); err != nil {
		return err
	}
	return os.WriteFile(a.menuBar.labelsFile, raw, 0o644)
}

func (a *App) menuBarClicked(id string) {
	switch id {
	case menuOpen:
		a.openMain("")
	case menuUpgradeAll:
		// In the window, so its progress and any password question can be seen.
		a.openMain(menuUpgradeAll)
	case menuQuit:
		application.Get().Quit()
	}
}

// watchUpdates checks for updates while mead's window is closed. When it's open,
// the page checks and calls SetUpdates.
func (a *App) watchUpdates(ctx context.Context, tick <-chan time.Time) {
	check := updateCheck{
		refresh:  brew.Update,
		outdated: a.outdatedHeld,
		snoozed:  a.store.IsSnoozed,
		notify:   func(id, title, body string) error { return a.notify.show(id, title, body) },
	}
	if a.background {
		check.run(ctx, a.menuBar)
	}
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick:
		}
		if !a.menuBar.isOn() || mainWindow() != nil {
			continue
		}
		// `brew upgrade` has replaced mead, so carry on as the new version.
		if a.UpdateAvailable() != "" {
			if err := a.restart(true); err != nil {
				log.Printf("menu bar: restarting: %v", err)
			}
			return
		}
		check.run(ctx, a.menuBar)
	}
}

// updateCheck looks for updates. Its parts are fields so tests can replace them.
type updateCheck struct {
	refresh  func(context.Context) error
	outdated func(context.Context, brew.Greedy) ([]brew.OutdatedPackage, error)
	snoozed  func(name string, isCask bool) bool
	notify   func(id, title, body string) error
}

func (c updateCheck) run(ctx context.Context, b *menuBar) {
	b.change(func(b *menuBar) { b.state.checking = true })
	defer b.change(func(b *menuBar) { b.state.checking = false })
	ctx, cancel := context.WithTimeout(ctx, checkTimeout)
	defer cancel()

	// `brew outdated` can still answer from what Homebrew fetched last time.
	if err := c.refresh(ctx); err != nil {
		log.Printf("menu bar: updating Homebrew: %v", err)
	}
	outdated, err := c.outdated(ctx, brew.Greedy{})
	if err != nil {
		log.Printf("menu bar: checking for updates: %v", err)
		b.change(func(b *menuBar) { b.state.failed = true })
		return
	}
	var names []string
	for _, p := range outdated {
		if !c.snoozed(p.Name, p.IsCask) && p.HeldDays == 0 {
			names = append(names, p.Name)
		}
	}
	if news := b.setUpdates(names); len(news) > 0 {
		b.mu.Lock()
		title := b.labels.available(len(names))
		b.mu.Unlock()
		if err := c.notify(updatesNotification, title, listNames(news)); err != nil {
			log.Printf("menu bar: notifying: %v", err)
		}
	}
}

// listNames keeps a notification readable: a few names, then how many more.
func listNames(names []string) string {
	const most = 5
	if len(names) <= most {
		return strings.Join(names, ", ")
	}
	return strings.Join(names[:most], ", ") + ", +" + strconv.Itoa(len(names)-most)
}
