//go:build darwin

package security

// revealCommand selects path in Finder.
func revealCommand(path string, _ bool) (string, []string) {
	return "open", []string{"-R", path}
}
