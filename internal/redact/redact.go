// Package redact removes what shouldn't leave this Mac from text: GitHub
// tokens, passwords in environment lines, email addresses, the user's name,
// the Mac's name and the home folder.
//
// Two levels exist. Scrub takes out secrets only, and is safe to run on
// anything mead shows or keeps, such as job output. A Redactor also removes
// who and where the user is, which is what a bug report needs.
package redact

import (
	"regexp"
	"sort"
	"strings"
	"sync"
)

// Mark replaces a secret.
const Mark = "[redacted]"

var (
	mu     sync.RWMutex
	secret string
)

// SetSecret registers the GitHub token the user saved, so it is removed from
// anything mead shows or keeps even if it doesn't look like a token. An empty
// string forgets it.
func SetSecret(token string) {
	mu.Lock()
	secret = strings.TrimSpace(token)
	mu.Unlock()
}

// Secret is the registered token, or "".
func Secret() string {
	mu.RLock()
	defer mu.RUnlock()
	return secret
}

var (
	// GitHub's token formats: ghp_ (classic), gho_, ghu_, ghs_, ghr_ and
	// github_pat_ (fine-grained).
	tokenPattern = regexp.MustCompile(`\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,})`)
	// A header that carries a credential.
	headerPattern = regexp.MustCompile(`(?i)\b(authorization|proxy-authorization|x-access-token)(\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?[^\s"',;]+`)
	// An environment line or assignment whose name says it is a secret, such
	// as HOMEBREW_GITHUB_API_TOKEN: abc or export NPM_TOKEN="abc".
	envPattern = regexp.MustCompile(`(?i)\b([A-Za-z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIALS?)[A-Za-z0-9_]*)(\s*[=:]\s*)("[^"\n]*"|'[^'\n]*'|[^\s"',;]+)`)
	// user:password@ in a web address.
	userinfoPattern = regexp.MustCompile(`([A-Za-z][A-Za-z0-9+.-]*://)[^\s/@:]+(?::[^\s/@]*)?@`)
	emailPattern    = regexp.MustCompile(`[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}`)
	// A person's folder under /Users, whoever it is.
	usersPattern = regexp.MustCompile(`/Users/[^/\s"']+`)
)

// envKeep says an env-style name that holds a setting, not a secret, even
// though it contains a word like TOKEN. brew config prints "set" for these.
func envValueIsPlain(v string) bool {
	v = strings.Trim(v, `"'`)
	return v == "" || v == "set" || v == "unset" || v == "true" || v == "false" || v == "0" || v == "1" || v == Mark
}

// Scrub removes secrets from text. It leaves paths and names alone.
func Scrub(s string) string {
	if s == "" {
		return s
	}
	if t := Secret(); len(t) >= 4 {
		s = strings.ReplaceAll(s, t, Mark)
	}
	s = tokenPattern.ReplaceAllString(s, Mark)
	s = headerPattern.ReplaceAllString(s, "${1}${2}"+Mark)
	s = envPattern.ReplaceAllStringFunc(s, func(m string) string {
		sub := envPattern.FindStringSubmatch(m)
		if envValueIsPlain(sub[3]) {
			return m
		}
		return sub[1] + sub[2] + Mark
	})
	s = userinfoPattern.ReplaceAllString(s, "${1}"+Mark+"@")
	return s
}

// Redactor removes what identifies the user, as well as secrets.
type Redactor struct {
	// Home is the home folder, such as /Users/sam. User is the account name
	// and Host the Mac's name.
	Home, User, Host string
	// Extra are other exact strings to remove, such as a name the user typed.
	Extra []string
}

// Text redacts s. The home folder becomes ~, the account name and the Mac's
// name are replaced, and so are email addresses, other people's folders under
// /Users and every secret Scrub knows.
func (r Redactor) Text(s string) string {
	if s == "" {
		return s
	}
	s = Scrub(s)
	home := strings.TrimRight(r.Home, "/")
	if len(home) > 1 {
		s = strings.ReplaceAll(s, home, "~")
	}
	// Secrets that carry an @ or a name would otherwise be cut up by what
	// follows, so emails go before the user's name.
	s = emailPattern.ReplaceAllStringFunc(s, func(m string) string {
		if strings.HasPrefix(m, "git@") { // git@github.com:owner/repo, a remote and not a person
			return m
		}
		return "[email]"
	})
	for _, host := range hostVariants(r.Host) {
		s = replaceWord(s, host, "[hostname]")
	}
	s = usersPattern.ReplaceAllString(s, "/Users/[user]")
	if u := strings.TrimSpace(r.User); u != "" {
		s = replaceUser(s, u)
	}
	for _, x := range r.Extra {
		if len(strings.TrimSpace(x)) >= 3 {
			s = strings.ReplaceAll(s, x, Mark)
		}
	}
	return s
}

// hostVariants are the forms a Mac's name shows up in: "Sams-MacBook-Pro",
// "Sams-MacBook-Pro.local" and its short form.
func hostVariants(host string) []string {
	host = strings.TrimSpace(host)
	if host == "" {
		return nil
	}
	set := map[string]bool{host: true}
	short, _, _ := strings.Cut(host, ".")
	set[short] = true
	out := []string{}
	for h := range set {
		if len(h) >= 3 && !genericHost[strings.ToLower(h)] {
			out = append(out, h)
		}
	}
	// Longest first, so the full name goes before its short form.
	sort.Slice(out, func(i, j int) bool { return len(out[i]) > len(out[j]) })
	return out
}

// genericHost names say nothing about anyone.
var genericHost = map[string]bool{"localhost": true, "mac": true, "macbook": true, "imac": true}

// replaceWord replaces word where it isn't part of a longer name, ignoring case.
func replaceWord(s, word, with string) string {
	re := regexp.MustCompile(`(?i)(^|[^A-Za-z0-9])` + regexp.QuoteMeta(word) + `($|[^A-Za-z0-9])`)
	// Matching consumes the neighbours, so run twice for words that touch.
	for range 2 {
		s = re.ReplaceAllString(s, "${1}"+with+"${2}")
	}
	return s
}

// replaceUser replaces the account name. A short or common name is replaced
// only where it is a path part or an owner, so ordinary words survive.
func replaceUser(s, user string) string {
	q := regexp.QuoteMeta(user)
	path := regexp.MustCompile(`(?i)(\b(?:owner|user|username|account|logname)[=: ]+)` + q + `\b`)
	s = path.ReplaceAllString(s, "${1}[user]")
	if len(user) < 4 || commonWord[strings.ToLower(user)] {
		return s
	}
	return replaceWord(s, user, "[user]")
}

var commonWord = map[string]bool{"admin": true, "user": true, "test": true, "root": true, "home": true, "mac": true, "brew": true, "macos": true, "local": true, "homebrew": true, "linuxbrew": true, "git": true, "node": true}
