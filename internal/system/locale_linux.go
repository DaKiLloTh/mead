//go:build linux

package system

import (
	"context"
	"os"
)

// SystemLocale returns the user's locale (e.g. "en-US") from the POSIX
// locale variables, or "" if none is set. The frontend then falls back to
// the webview's own language.
func SystemLocale(context.Context) string {
	return localeFromEnv(os.Getenv)
}
