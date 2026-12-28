package redact

import (
	"strings"
	"testing"
)

// Made-up secrets, never real ones. Built from parts so a scanner doesn't flag the file.
var (
	classic = "ghp_" + strings.Repeat("a1B2", 9)
	oauth   = "gho_" + strings.Repeat("Zy9x", 9)
	user2s  = "ghu_" + strings.Repeat("Qw3e", 9)
	server  = "ghs_" + strings.Repeat("Rt5y", 9)
	fine    = "github_pat_11ABCDEFG0" + strings.Repeat("x9_Y", 12)
)

func TestScrubTokens(t *testing.T) {
	for _, tok := range []string{classic, oauth, user2s, server, fine} {
		in := "failed with " + tok + " in the middle"
		got := Scrub(in)
		if strings.Contains(got, tok) || strings.Contains(got, tok[:10]) {
			t.Errorf("token survived: %q", got)
		}
		if !strings.Contains(got, "failed with "+Mark+" in the middle") {
			t.Errorf("surroundings changed: %q", got)
		}
	}
}

func TestScrubTokenAtEdgesAndInURLsAndQuotes(t *testing.T) {
	cases := []string{
		classic,
		`"` + classic + `"`,
		"https://x-access-token:" + classic + "@github.com/Homebrew/brew",
		"token=" + classic + "&x=1",
		"(" + fine + ")",
	}
	for _, c := range cases {
		got := Scrub(c)
		for _, tok := range []string{classic, fine} {
			if strings.Contains(got, tok) {
				t.Errorf("%q kept a token: %q", c, got)
			}
		}
	}
}

func TestScrubHeaders(t *testing.T) {
	for _, in := range []string{
		"Authorization: Bearer hunter2hunter2",
		"authorization: token hunter2hunter2",
		"-H 'Authorization: Basic aHVudGVyMjpodW50ZXIy'",
		"Proxy-Authorization: Basic aHVudGVyMjpodW50ZXIy",
	} {
		got := Scrub(in)
		if strings.Contains(got, "hunter2") || strings.Contains(got, "aHVudGVy") {
			t.Errorf("header kept its credential: %q -> %q", in, got)
		}
		if !strings.Contains(strings.ToLower(got), "authorization") {
			t.Errorf("header name lost: %q", got)
		}
	}
}

func TestScrubEnvLines(t *testing.T) {
	cases := map[string]string{
		"HOMEBREW_GITHUB_API_TOKEN=abc123secret":      "HOMEBREW_GITHUB_API_TOKEN=" + Mark,
		"HOMEBREW_GITHUB_API_TOKEN: abc123secret":     "HOMEBREW_GITHUB_API_TOKEN: " + Mark,
		`export NPM_TOKEN="abc 123"`:                  "export NPM_TOKEN=" + Mark,
		"AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG": "AWS_SECRET_ACCESS_KEY=" + Mark,
		"DB_PASSWORD='p@ss word'":                     "DB_PASSWORD=" + Mark,
	}
	for in, want := range cases {
		if got := Scrub(in); got != want {
			t.Errorf("Scrub(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestScrubKeepsSettingsThatOnlySayTheyAreSet(t *testing.T) {
	for _, in := range []string{"HOMEBREW_GITHUB_API_TOKEN: set", "HOMEBREW_GITHUB_API_TOKEN: unset", "HOMEBREW_NO_INSTALL_FROM_API: 1"} {
		if got := Scrub(in); got != in {
			t.Errorf("Scrub(%q) = %q", in, got)
		}
	}
}

func TestScrubURLCredentials(t *testing.T) {
	got := Scrub("https://sam:hunter2@proxy.example.com:8080/x and http://onlyuser@host/y")
	if strings.Contains(got, "hunter2") || strings.Contains(got, "sam:") || strings.Contains(got, "onlyuser") {
		t.Errorf("credentials survived: %q", got)
	}
	if !strings.Contains(got, "proxy.example.com:8080/x") {
		t.Errorf("host lost: %q", got)
	}
}

func TestSecretRegistered(t *testing.T) {
	SetSecret("plainsecretvalue99")
	t.Cleanup(func() { SetSecret("") })
	if Secret() != "plainsecretvalue99" {
		t.Fatal("not kept")
	}
	got := Scrub("curl said plainsecretvalue99 twice: plainsecretvalue99")
	if strings.Contains(got, "plainsecret") {
		t.Errorf("registered secret survived: %q", got)
	}
	SetSecret("")
	if Scrub("plainsecretvalue99") != "plainsecretvalue99" {
		t.Error("a forgotten secret should no longer be scrubbed")
	}
	SetSecret("ab") // too short to be safe to search for
	if Scrub("a table about it") != "a table about it" {
		t.Error("a very short secret must not mangle text")
	}
}

func TestScrubEmpty(t *testing.T) {
	if Scrub("") != "" {
		t.Fatal("empty")
	}
}

var sam = Redactor{Home: "/Users/samwise", User: "samwise", Host: "Sams-MacBook-Pro.local"}

func TestTextHomeBecomesTilde(t *testing.T) {
	got := sam.Text("config at /Users/samwise/.config/homebrew/brew.env and /Users/samwise")
	if got != "config at ~/.config/homebrew/brew.env and ~" {
		t.Errorf("got %q", got)
	}
}

func TestTextHomeWithTrailingSlash(t *testing.T) {
	r := Redactor{Home: "/Users/samwise/"}
	if got := r.Text("/Users/samwise/x"); got != "~/x" {
		t.Errorf("got %q", got)
	}
}

func TestTextOtherPeoplesFolders(t *testing.T) {
	got := sam.Text("/Users/frodo/Library and /Users/Shared/x")
	if strings.Contains(got, "frodo") {
		t.Errorf("another person's name survived: %q", got)
	}
}

func TestTextUsername(t *testing.T) {
	for in, bad := range map[string]string{
		"owner: samwise group: staff":     "samwise",
		"Logged in as samwise on ttys001": "samwise",
		"SAMWISE did this":                "SAMWISE",
		"user=samwise":                    "samwise",
		"samwise-laptop":                  "samwise",
		"/Users/samwise/bin":              "samwise",
	} {
		if got := sam.Text(in); strings.Contains(strings.ToLower(got), bad[:3]+"wi") {
			t.Errorf("%q kept the name: %q", in, got)
		}
	}
}

func TestTextShortOrCommonUsernamesOnlyInPaths(t *testing.T) {
	r := Redactor{Home: "/Users/al", User: "al"}
	if got := r.Text("a total almond alert"); got != "a total almond alert" {
		t.Errorf("ordinary words changed: %q", got)
	}
	if got := r.Text("owner: al"); strings.Contains(got, "al") && strings.Contains(got, "owner: al") {
		t.Errorf("owner kept: %q", got)
	}
	r = Redactor{Home: "/Users/admin", User: "admin"}
	if got := r.Text("admin rights for admin group"); got != "admin rights for admin group" {
		t.Errorf("common word changed: %q", got)
	}
	if got := r.Text("/Users/admin/x"); got != "~/x" {
		t.Errorf("home not changed: %q", got)
	}
}

func TestTextHostnames(t *testing.T) {
	for _, in := range []string{
		"host Sams-MacBook-Pro.local ok",
		"host Sams-MacBook-Pro ok",
		"host sams-macbook-pro.local ok",
		"(Sams-MacBook-Pro)",
	} {
		got := sam.Text(in)
		if strings.Contains(strings.ToLower(got), "sams-macbook") {
			t.Errorf("%q kept the host: %q", in, got)
		}
	}
	if got := sam.Text("Sams-MacBook-Pro-2 is what macOS calls a clash"); strings.Contains(got, "Sams") {
		t.Errorf("clash name kept the host: %q", got)
	}
}

func TestTextGenericHostsAreLeft(t *testing.T) {
	r := Redactor{Host: "localhost"}
	if got := r.Text("connect to localhost"); got != "connect to localhost" {
		t.Errorf("got %q", got)
	}
}

func TestTextEmails(t *testing.T) {
	got := sam.Text("report from sam.wise+brew@example.co.uk and git@github.com:Homebrew/brew.git")
	if strings.Contains(got, "sam.wise") || strings.Contains(got, "example.co.uk") {
		t.Errorf("email survived: %q", got)
	}
	if !strings.Contains(got, "git@github.com:Homebrew/brew.git") {
		t.Errorf("git remote changed: %q", got)
	}
}

func TestTextAlsoScrubsSecrets(t *testing.T) {
	got := sam.Text("HOMEBREW_GITHUB_API_TOKEN=" + classic + " in /Users/samwise/x")
	if strings.Contains(got, classic) || strings.Contains(got, "samwise") {
		t.Errorf("got %q", got)
	}
}

func TestTextExtra(t *testing.T) {
	r := Redactor{Extra: []string{"Project Bilbo", "ab"}}
	got := r.Text("Project Bilbo and abc")
	if strings.Contains(got, "Bilbo") || !strings.Contains(got, "abc") {
		t.Errorf("got %q", got)
	}
}

func TestTextEmptyRedactorStillScrubs(t *testing.T) {
	if got := (Redactor{}).Text("x " + classic); strings.Contains(got, classic) {
		t.Errorf("got %q", got)
	}
	if (Redactor{}).Text("") != "" {
		t.Fatal("empty")
	}
}

func TestTextKeepsBrewConfigShape(t *testing.T) {
	in := "HOMEBREW_VERSION: 5.0.3\nHOMEBREW_PREFIX: /opt/homebrew\nmacOS: 15.2-arm64\nHOMEBREW_GITHUB_API_TOKEN: set"
	if got := sam.Text(in); got != in {
		t.Errorf("brew config changed:\n%s", got)
	}
}
