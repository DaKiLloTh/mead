package brew

import "testing"

// Answers the way brew does: HOMEBREW_NO_ANALYTICS wins over the saved setting.
const fakeAnalytics = `
[ "$*" = "analytics state" ] || { echo "unexpected: $*" >&2; exit 1; }
[ -n "$HOMEBREW_NO_ANALYTICS_THIS_RUN" ] || { echo "would be reported" >&2; exit 1; }
if [ -n "$HOMEBREW_NO_ANALYTICS" ] || [ "$SAVED" = off ]; then
  echo "InfluxDB analytics are disabled."
else
  echo "InfluxDB analytics are enabled."
fi
echo "Google Analytics were destroyed."
`

func TestAnalyticsEnabled(t *testing.T) {
	fakeBrewScript(t, fakeAnalytics)
	for saved, want := range map[string]bool{"on": true, "off": false} {
		t.Setenv("SAVED", saved)
		got, err := AnalyticsEnabled(t.Context())
		if err != nil || got != want {
			t.Errorf("saved %s: got %v, %v", saved, got, err)
		}
	}
}

func TestAnalyticsEnabledReportsFailure(t *testing.T) {
	fakeBrewScript(t, "echo broken >&2; exit 1")
	if _, err := AnalyticsEnabled(t.Context()); err == nil {
		t.Error("want an error")
	}
}
