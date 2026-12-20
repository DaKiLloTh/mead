// Package menus builds native menus from a description the page sends. The page
// owns their contents, because that's where the translations and the state are.
package menus

import "github.com/wailsapp/wails/v3/pkg/application"

// Item is one entry in a menu.
type Item struct {
	// ID is reported back when the item is clicked. Items with a Role don't
	// need one.
	ID    string `json:"id,omitempty"`
	Label string `json:"label,omitempty"`
	// Shortcut is in Wails' form, such as "CmdOrCtrl+R".
	Shortcut string `json:"shortcut,omitempty"`
	// Role makes it a standard item that macOS or Wails handles, such as
	// "copy". The names are the keys of roles.
	Role      string `json:"role,omitempty"`
	Disabled  bool   `json:"disabled,omitempty"`
	Separator bool   `json:"separator,omitempty"`
	// Items makes it a submenu.
	Items []Item `json:"items,omitempty"`
}

var roles = map[string]application.Role{
	"about":       application.About,
	"services":    application.ServicesMenu,
	"hide":        application.Hide,
	"hideOthers":  application.HideOthers,
	"showAll":     application.UnHide,
	"quit":        application.Quit,
	"closeWindow": application.CloseWindow,
	"undo":        application.Undo,
	"redo":        application.Redo,
	"cut":         application.Cut,
	"copy":        application.Copy,
	"paste":       application.Paste,
	"delete":      application.Delete,
	"selectAll":   application.SelectAll,
	"minimize":    application.Minimise,
	"zoom":        application.Zoom,
	"front":       application.Front,
	"fullScreen":  application.ToggleFullscreen,
	// A submenu that macOS adds the open windows to.
	"window": application.WindowMenu,
}

// Fill replaces what's in the menu. clicked gets the ID of an item when it's
// chosen.
func Fill(menu *application.Menu, items []Item, clicked func(id string)) {
	menu.Clear()
	add(menu, items, clicked)
}

func add(menu *application.Menu, items []Item, clicked func(id string)) {
	added := 0
	for _, item := range items {
		role, hasRole := roles[item.Role]
		switch {
		case item.Separator:
			menu.AddSeparator()
		case len(item.Items) > 0:
			add(menu.AddSubmenu(item.Label), item.Items, clicked)
			if hasRole {
				menu.ItemAt(added).SetRole(role)
			}
		case hasRole:
			menu.AddRole(role)
			menu.ItemAt(added).SetLabel(item.Label)
		case item.Role != "":
			continue // a role this version doesn't know
		default:
			entry := menu.Add(item.Label).SetEnabled(!item.Disabled)
			if item.Shortcut != "" {
				entry.SetAccelerator(item.Shortcut)
			}
			entry.OnClick(func(*application.Context) { clicked(item.ID) })
		}
		added++
	}
}
