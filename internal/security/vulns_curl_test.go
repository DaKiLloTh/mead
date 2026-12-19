package security

import (
	"context"
	"errors"
	"testing"
)

func TestRunVulns(t *testing.T) {
	// What `brew vulns --json` printed on Ubuntu 22.04 (curl 7.81).
	oldCurl := errors.New("Error: OSV API request to https://api.osv.dev/v1/querybatch failed (curl exit 2): curl: option --json: is unknown")
	offline := errors.New("Error: OSV API request failed (curl exit 6)")
	findings := errors.New("exit status 1")

	type result struct {
		out string
		err error
	}
	cases := []struct {
		name    string
		results []result
		want    result
	}{
		{"system curl works", []result{{"{}", nil}}, result{"{}", nil}},
		{"findings exit non-zero", []result{{"{}", findings}}, result{"{}", findings}},
		{"other failures aren't retried", []result{{"", offline}}, result{"", offline}},
		{"brewed curl works", []result{{"", oldCurl}, {"{}", nil}}, result{"{}", nil}},
		{"no brewed curl", []result{{"", oldCurl}, {"", oldCurl}}, result{"", errCurlTooOld}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			calls := 0
			run := func(_ context.Context, env []string, _ ...string) (string, error) {
				if calls == 1 && (len(env) != 1 || env[0] != "HOMEBREW_FORCE_BREWED_CURL=1") {
					t.Errorf("retry env = %v", env)
				}
				r := c.results[calls]
				calls++
				return r.out, r.err
			}
			out, err := runVulns(context.Background(), run, []string{"vulns", "--json"})
			if out != c.want.out || !errors.Is(err, c.want.err) {
				t.Errorf("got (%q, %v), want (%q, %v)", out, err, c.want.out, c.want.err)
			}
			if calls != len(c.results) {
				t.Errorf("ran brew %d times, want %d", calls, len(c.results))
			}
		})
	}
}
