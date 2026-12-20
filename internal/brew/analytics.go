package brew

import (
	"context"
	"slices"
	"strings"
)

// AnalyticsEnabled reports whether Homebrew sends analytics when the user runs
// brew themselves. Env turns them off for mead's own commands, and brew would
// then always answer that they're disabled, so this asks without that variable.
// HOMEBREW_NO_ANALYTICS_THIS_RUN stops the question itself being reported.
func AnalyticsEnabled(ctx context.Context) (bool, error) {
	env := slices.DeleteFunc(Env(), func(kv string) bool { return kv == "HOMEBREW_NO_ANALYTICS=1" })
	out, err := runBrewWithEnv(ctx, append(env, "HOMEBREW_NO_ANALYTICS_THIS_RUN=1"), "analytics", "state")
	if err != nil {
		return false, err
	}
	return strings.Contains(out, "analytics are enabled"), nil
}
