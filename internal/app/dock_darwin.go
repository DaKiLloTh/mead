//go:build darwin && !server

package app

import "github.com/wailsapp/wails/v3/pkg/services/dock"

var dockIcon = dock.New()

// showDockIcon puts mead in the Dock, or takes it out while only its menu bar
// item is showing.
func showDockIcon(show bool) {
	if show {
		dockIcon.ShowAppIcon()
	} else {
		dockIcon.HideAppIcon()
	}
}

// setDockBadge shows the label on mead's Dock icon, or nothing if it's empty.
func setDockBadge(label string) error {
	if label == "" {
		return dockIcon.RemoveBadge()
	}
	return dockIcon.SetBadge(label)
}
