package app

import "strconv"

// SetUpdateCount shows how many packages can be upgraded on mead's Dock icon.
func (a *App) SetUpdateCount(count int) error {
	return setDockBadge(updateBadge(count))
}

// updateBadge is the Dock label for a number of updates: none at all for zero.
func updateBadge(count int) string {
	if count <= 0 {
		return ""
	}
	return strconv.Itoa(count)
}
