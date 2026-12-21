package brew

import (
	"context"
	"regexp"
)

var wouldFree = regexp.MustCompile(`would free approximately (\S+) of disk space`)

// CleanupWouldFree is how much `brew cleanup` would free, as brew prints it,
// such as "208.1MB". Empty means nothing.
func CleanupWouldFree(ctx context.Context) (string, error) {
	out, err := RunBrew(ctx, "cleanup", "--dry-run")
	if err != nil {
		return "", err
	}
	return cleanupFreed(out), nil
}

func cleanupFreed(out string) string {
	if m := wouldFree.FindStringSubmatch(out); m != nil {
		return m[1]
	}
	return ""
}
