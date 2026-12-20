package menus

import (
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestFill(t *testing.T) {
	menu := application.NewMenu()
	menu.Add("left over")
	Fill(menu, []Item{
		{Label: "Homebrew", Items: []Item{
			{ID: "update", Label: "Update Homebrew", Shortcut: "CmdOrCtrl+U", Disabled: true},
			{Separator: true},
			{ID: "refresh", Label: "Refresh"},
		}},
		{Role: "from the future", Label: "Skipped"},
		{Role: "copy", Label: "Kopieren"},
		{Role: "window", Label: "Fenster", Items: []Item{{Role: "minimize", Label: "Im Dock ablegen"}}},
	}, func(string) {})

	if menu.FindByLabel("left over") != nil {
		t.Error("the old contents are still there")
	}
	if menu.FindByLabel("Skipped") != nil {
		t.Error("an unknown role was added")
	}

	update := menu.FindByLabel("Update Homebrew")
	if update == nil || update.Enabled() || update.GetAccelerator() == "" {
		t.Errorf("update = %+v, want it disabled with a shortcut", update)
	}
	homebrew := menu.ItemAt(0).GetSubmenu()
	if !homebrew.ItemAt(1).IsSeparator() {
		t.Error("the separator is missing")
	}
	if refresh := homebrew.ItemAt(2); !refresh.Enabled() || refresh.GetAccelerator() != "" {
		t.Errorf("refresh = %+v, want it enabled with no shortcut", refresh)
	}
	if got := menu.ItemAt(1).Label(); got != "Kopieren" {
		t.Errorf("copy is labelled %q, want the page's label", got)
	}
	if window := menu.ItemAt(2); !window.IsSubmenu() || window.GetSubmenu().ItemAt(0).Label() != "Im Dock ablegen" {
		t.Errorf("window = %+v, want a submenu with the page's labels", window)
	}
}

func TestEveryRoleIsSupported(t *testing.T) {
	for name, role := range roles {
		switch name {
		case "window": // only used on a submenu
			continue
		case "hide", "quit", "about": // Wails needs a running app for these
			continue
		}
		menu := application.NewMenu()
		menu.AddRole(role)
		if menu.ItemAt(0) == nil {
			t.Errorf("Wails has no item for %q", name)
		}
	}
}
