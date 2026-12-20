//go:build darwin && !server

package app

import "github.com/wailsapp/wails/v3/pkg/services/dock"

var dockIcon = dock.New()

// setDockBadge shows the label on mead's Dock icon, or nothing if it's empty.
func setDockBadge(label string) error {
	if label == "" {
		return dockIcon.RemoveBadge()
	}
	return dockIcon.SetBadge(label)
}
