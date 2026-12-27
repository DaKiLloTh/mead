package deeplink

import (
	"errors"
	"strings"
	"testing"
)

func TestParseAccepts(t *testing.T) {
	cases := []struct {
		raw  string
		want Action
		cmd  string
	}{
		{"mead://updates", Action{Kind: Updates}, "link:updates"},
		{"mead://updates/", Action{Kind: Updates}, "link:updates"},
		{"MEAD://Updates", Action{Kind: Updates}, "link:updates"},
		{"mead://search", Action{Kind: Search}, "link:search:"},
		{"mead://search?q=wget", Action{Kind: Search, Query: "wget"}, "link:search:wget"},
		{"mead://search/?q=node+js", Action{Kind: Search, Query: "node js"}, "link:search:node js"},
		{"mead://search?q=%20a%3Ab%20", Action{Kind: Search, Query: "a:b"}, "link:search:a:b"},
		{"mead://search?q=caf%C3%A9", Action{Kind: Search, Query: "café"}, "link:search:café"},
		{"mead://package/wget", Action{Kind: Package, Name: "wget"}, "link:package::wget"},
		{"mead://package/node@22", Action{Kind: Package, Name: "node@22"}, "link:package::node@22"},
		{"mead://package/firefox?type=cask", Action{Kind: Package, Name: "firefox", Type: "cask"}, "link:package:cask:firefox"},
		{"mead://install/firefox?type=CASK", Action{Kind: Install, Name: "firefox", Type: "cask"}, "link:install:cask:firefox"},
		{"mead://install/jq?type=formula", Action{Kind: Install, Name: "jq", Type: "formula"}, "link:install:formula:jq"},
		{"mead://install/jq#top", Action{Kind: Install, Name: "jq"}, "link:install::jq"},
	}
	for _, c := range cases {
		got, err := Parse(c.raw)
		if err != nil {
			t.Errorf("%q: %v", c.raw, err)
			continue
		}
		if got != c.want {
			t.Errorf("%q: got %+v, want %+v", c.raw, got, c.want)
		}
		if got.Command() != c.cmd {
			t.Errorf("%q: command %q, want %q", c.raw, got.Command(), c.cmd)
		}
		if !strings.HasPrefix(got.Command(), Prefix) {
			t.Errorf("%q: command lacks prefix", c.raw)
		}
	}
}

func TestParseRejects(t *testing.T) {
	long := strings.Repeat("a", maxLength)
	bad := []string{
		"",
		"mead",
		"mead:",
		"mead:updates",
		"mead:///updates",
		"http://updates",
		"https://example.com/mead://updates",
		"file:///etc/passwd",
		"javascript:alert(1)",
		"meadx://updates",
		"mead://",
		"mead://unknown",
		"mead://uninstall/jq",
		"mead://upgrade/jq",
		"mead://updates/now",
		"mead://updates?run=1",
		"mead://updates:80",
		"mead://user@updates",
		"mead://user:pw@package/jq",
		"mead://search/extra?q=a",
		"mead://search?q=a&q=b",
		"mead://search?q=a&run=upgrade",
		"mead://search?q=" + strings.Repeat("a", maxQueryLength+1),
		"mead://search?q=--repology",
		"mead://search?q=%20-h",
		"mead://search?q=-",
		"mead://search?q=a%00b",
		"mead://search?q=a%0Ab",
		"mead://search?q=%ff",
		"mead://search?q=%zz",
		"mead://search?q=a;b%",
		"mead://package",
		"mead://package/",
		"mead://package//jq",
		"mead://package/jq/",
		"mead://package/someone/tap/thing",
		"mead://package/someone/homebrew-tap/thing",
		"mead://install/someone/tap/thing?type=cask",
		"mead://package/someone%2Ftap%2Fthing",
		"mead://package/someone%2ftap%2fthing",
		"mead://package/someone%252Ftap%252Fthing",
		"mead://package/someone%25252Ftap%25252Fthing",
		"mead://package/someone/tap",
		"mead://package/%2Fthing",
		"mead://package/-f",
		"mead://package/--force",
		"mead://package/..",
		"mead://package/../jq",
		"mead://package/a%2F..%2Fb",
		"mead://package/jq%00",
		"mead://package/jq%20--force",
		"mead://package/jq;rm -rf ~",
		"mead://package/$(whoami)",
		"mead://package/`id`",
		"mead://package/jq|cat",
		"mead://package/jq&x=1",
		"mead://package/<script>",
		"mead://package/jq?type=tap",
		"mead://package/jq?type=cask&type=formula",
		"mead://package/jq?type=cask&force=1",
		"mead://package/jq?force=1",
		"mead://install/jq?cask=1",
		"mead://install/\u202ejq",
		"mead://install/jq\n",
		"mead://install/j q",
		"mead://install/" + long,
		"mead://install/%",
		"mead://package/jq?type=%",
		" mead://updates",
	}
	for _, raw := range bad {
		got, err := Parse(raw)
		if err == nil {
			t.Errorf("%q should be rejected, got %+v", raw, got)
		} else if !errors.Is(err, ErrInvalid) {
			t.Errorf("%q: error %v doesn't wrap ErrInvalid", raw, err)
		}
	}
}

// Whatever comes in, an accepted link only ever goes to a page the command names.
func FuzzParse(f *testing.F) {
	for _, s := range []string{"mead://updates", "mead://search?q=x", "mead://install/jq?type=cask", "mead://package/someone/tap/thing", "mead://package/a%2Fb/c", "mead://package/a%252Fb", "%", "mead://\x00"} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, raw string) {
		a, err := Parse(raw)
		if err != nil {
			return
		}
		c := a.Command()
		if !strings.HasPrefix(c, Prefix) || strings.ContainsAny(c, "\n\r\x00") {
			t.Fatalf("%q gave command %q", raw, c)
		}
	})
}
