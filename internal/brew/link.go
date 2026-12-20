package brew

import (
	"context"
	"strings"
)

// LinkPreview lists what linking a formula would delete: files already in
// Homebrew's prefix that are in the way. A symlink is shown with what it points
// at, as "/opt/homebrew/bin/node -> /opt/homebrew/Cellar/node/24.1.0/bin/node".
func LinkPreview(ctx context.Context, name string) ([]string, error) {
	out, err := RunBrew(ctx, "link", "--formula", "--overwrite", "--dry-run", name)
	if err != nil {
		return nil, err
	}
	return parseLinkPreview(out), nil
}

// parseLinkPreview reads the paths under "Would remove:". Advice about PATH can
// follow them, after a blank line.
func parseLinkPreview(out string) []string {
	files := []string{}
	_, list, found := strings.Cut(out, "Would remove:\n")
	if !found {
		return files
	}
	for line := range strings.SplitSeq(list, "\n") {
		if !strings.HasPrefix(line, "/") {
			break
		}
		files = append(files, strings.TrimSpace(line))
	}
	return files
}
