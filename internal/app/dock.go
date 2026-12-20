package app

import "strconv"

// SetUpdates shows how many packages can be upgraded, on mead's Dock icon and in
// the menu bar.
func (a *App) SetUpdates(names []string) error {
	a.menuBar.setUpdates(names)
	return setDockBadge(updateBadge(len(names)))
}

// updateBadge is the Dock label for a number of updates: none at all for zero.
func updateBadge(count int) string {
	if count <= 0 {
		return ""
	}
	return strconv.Itoa(count)
}
