package security

import (
	"context"
	"fmt"
	"os"
	"strings"

	"mead/internal/system"
)

// RevealPath shows path in the system's file manager: selected in Finder on
// macOS, or as an open folder on Linux (see revealCommand in
// reveal_darwin.go and reveal_linux.go).
func RevealPath(ctx context.Context, path string) error {
	if path == "" {
		return fmt.Errorf("no path to reveal")
	}
	info, err := os.Stat(path)
	if err != nil {
		return fmt.Errorf("not found: %s", path)
	}
	name, args := revealCommand(path, info.IsDir())
	out, err := system.RunCmd(ctx, name, args...)
	if err != nil {
		if msg := strings.TrimSpace(out); msg != "" {
			return fmt.Errorf("couldn't open %s: %s", path, msg)
		}
		return fmt.Errorf("couldn't open %s: %w", path, err)
	}
	return nil
}
