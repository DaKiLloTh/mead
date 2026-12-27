// Package deeplink reads the mead:// links other apps open, such as a Shortcut
// or a Raycast command. A link only ever takes mead to a page. It never
// changes anything, so installing still needs a click on the package's own
// Install button.
package deeplink

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
	"unicode"
	"unicode/utf8"

	"mead/internal/brew"
)

// Scheme is the URL scheme mead registers (see build/darwin/Info.plist).
const Scheme = "mead"

// Prefix marks a page command that came from a link. See Action.Command.
const Prefix = "link:"

const (
	maxLength      = 2048
	maxQueryLength = 200
)

// Kind says where a link goes.
type Kind string

const (
	// Updates opens the Updates page.
	Updates Kind = "updates"
	// Search opens Search, with the text typed in.
	Search Kind = "search"
	// Package opens a package's details.
	Package Kind = "package"
	// Install opens a package's details, like Package. It says what the link
	// is for, but the user still has to press Install.
	Install Kind = "install"
)

// Action is a link that has passed every check.
type Action struct {
	Kind Kind
	// Query is the search text, for Search.
	Query string
	// Name is the formula or cask, for Package and Install.
	Name string
	// Type is "formula", "cask" or "" when the link doesn't say.
	Type string
}

// ErrInvalid is wrapped by every error Parse returns.
var ErrInvalid = errors.New("not a link mead opens")

func invalid(format string, args ...any) error {
	return fmt.Errorf("%w: %s", ErrInvalid, fmt.Sprintf(format, args...))
}

// Parse checks a link and says where it goes. It accepts:
//
//	mead://updates
//	mead://search?q=text
//	mead://package/<name>[?type=cask|formula]
//	mead://install/<name>[?type=cask|formula]
//
// and rejects everything else, including any other query parameter.
func Parse(raw string) (Action, error) {
	if len(raw) > maxLength {
		return Action{}, invalid("too long")
	}
	if hasControl(raw) {
		return Action{}, invalid("control characters")
	}
	u, err := url.Parse(raw)
	if err != nil {
		return Action{}, invalid("unreadable")
	}
	if !strings.EqualFold(u.Scheme, Scheme) {
		return Action{}, invalid("wrong scheme")
	}
	if u.Opaque != "" || u.User != nil || u.Port() != "" {
		return Action{}, invalid("unexpected parts")
	}
	query, err := url.ParseQuery(u.RawQuery)
	if err != nil {
		return Action{}, invalid("unreadable query")
	}
	path := strings.TrimPrefix(u.Path, "/")
	switch kind := Kind(strings.ToLower(u.Hostname())); kind {
	case Updates:
		if path != "" || len(query) > 0 {
			return Action{}, invalid("updates takes nothing more")
		}
		return Action{Kind: Updates}, nil
	case Search:
		if path != "" {
			return Action{}, invalid("search takes no path")
		}
		if err := onlyKeys(query, "q"); err != nil {
			return Action{}, err
		}
		text := strings.TrimSpace(query.Get("q"))
		if len(query["q"]) > 1 || utf8.RuneCountInString(text) > maxQueryLength || hasControl(text) || strings.HasPrefix(text, "-") {
			return Action{}, invalid("bad search text")
		}
		return Action{Kind: Search, Query: text}, nil
	case Package, Install:
		if err := onlyKeys(query, "type"); err != nil {
			return Action{}, err
		}
		// A tap-qualified name (user/tap/name) makes Homebrew add that tap, even
		// for `brew info`, and run its code. Links only name packages from
		// taps that are already there.
		if strings.Contains(path, "/") || brew.ValidName(path) != nil {
			return Action{}, invalid("bad package name")
		}
		typ := strings.ToLower(query.Get("type"))
		if len(query["type"]) > 1 || typ != "" && typ != "formula" && typ != "cask" {
			return Action{}, invalid("type is formula or cask")
		}
		return Action{Kind: kind, Name: path, Type: typ}, nil
	}
	return Action{}, invalid("unknown action")
}

func onlyKeys(query url.Values, allowed string) error {
	for key := range query {
		if key != allowed {
			return invalid("unknown parameter")
		}
	}
	return nil
}

func hasControl(s string) bool {
	return strings.IndexFunc(s, func(r rune) bool { return unicode.IsControl(r) || r == utf8.RuneError }) >= 0
}

// Command is what the page is sent to carry the link out: "link:updates",
// "link:search:<text>", "link:package:<type>:<name>" or
// "link:install:<type>:<name>", where the type may be empty. The page reads it
// with the same rules (see frontend/src/lib/deepLink.ts).
func (a Action) Command() string {
	switch a.Kind {
	case Search:
		return Prefix + "search:" + a.Query
	case Package, Install:
		return Prefix + string(a.Kind) + ":" + a.Type + ":" + a.Name
	}
	return Prefix + string(a.Kind)
}
