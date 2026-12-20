//go:build !darwin || server

package app

func showDockIcon(bool) {}

// setDockBadge does nothing here: Linux and the browser build have no Dock.
func setDockBadge(string) error { return nil }
