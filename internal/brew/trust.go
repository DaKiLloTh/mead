package brew

import (
	"context"
	"encoding/json/v2"
	"errors"
	"fmt"
	"slices"
	"strings"
)

// TrustKind is what a trust entry lets Homebrew load.
type TrustKind string

const (
	// TrustTap trusts everything in a tap, including what is added to it later.
	TrustTap TrustKind = "tap"
	// TrustFormula trusts one formula from a tap.
	TrustFormula TrustKind = "formula"
	// TrustCask trusts one cask from a tap.
	TrustCask TrustKind = "cask"
	// TrustCommand trusts one external command (brew-<name>) from a tap.
	TrustCommand TrustKind = "command"
)

// trustKinds is in the order Homebrew lists them and mead shows them.
var trustKinds = []TrustKind{TrustTap, TrustFormula, TrustCask, TrustCommand}

// TrustEntry is one thing Homebrew has been told to trust, from
// `brew trust --json=v1`.
type TrustEntry struct {
	Kind TrustKind `json:"kind"`
	// Name is the entry as Homebrew stores it: user/repo for a tap, and
	// user/repo/name for a formula, cask or command.
	Name string `json:"name"`
	// Tap is the tap the entry belongs to (Name itself for a tap).
	Tap string `json:"tap"`
	// Item is the formula, cask or command name. Empty for a tap.
	Item string `json:"item"`
	// ByRemote is set for a tap trusted by its web address instead of its
	// user/repo name, which Homebrew does for a tap with a custom remote.
	ByRemote bool `json:"byRemote"`
	// TrustedAt is when mead last trusted it, an RFC 3339 time. Homebrew
	// doesn't date its entries, so it's empty for one trusted from a terminal.
	TrustedAt string `json:"trustedAt,omitempty"`
}

// TrustList is everything Homebrew trusts. Homebrew's own taps are always
// trusted and never listed.
type TrustList struct {
	// Supported is false for a Homebrew that has no `brew trust` (before 6).
	Supported bool         `json:"supported"`
	Entries   []TrustEntry `json:"entries"`
}

// trustJSON is `brew trust --json=v1`.
type trustJSON struct {
	Taps     []string `json:"taps"`
	Formulae []string `json:"formulae"`
	Casks    []string `json:"casks"`
	Commands []string `json:"commands"`
}

// ParseTrust reads `brew trust --json=v1`. Entries are in Homebrew's order
// (taps, formulae, casks, commands) and sorted by name within each.
func ParseTrust(out string) (TrustList, error) {
	var raw trustJSON
	if err := json.Unmarshal([]byte(out), &raw); err != nil {
		return TrustList{}, fmt.Errorf("parsing brew trust output: %w", err)
	}
	list := TrustList{Supported: true, Entries: []TrustEntry{}}
	for _, kind := range trustKinds {
		var names []string
		switch kind {
		case TrustTap:
			names = raw.Taps
		case TrustFormula:
			names = raw.Formulae
		case TrustCask:
			names = raw.Casks
		case TrustCommand:
			names = raw.Commands
		}
		for _, name := range slices.Sorted(slices.Values(names)) {
			list.Entries = append(list.Entries, trustEntry(kind, name))
		}
	}
	return list, nil
}

func trustEntry(kind TrustKind, name string) TrustEntry {
	e := TrustEntry{Kind: kind, Name: name, Tap: name}
	if kind == TrustTap {
		e.ByRemote = LooksLikeRemote(name) || strings.Count(name, "/") != 1
		return e
	}
	if i := strings.LastIndex(name, "/"); i > 0 {
		e.Tap, e.Item = name[:i], name[i+1:]
	}
	return e
}

// LoadTrust lists what Homebrew trusts. It only reads.
func LoadTrust(ctx context.Context) (TrustList, error) {
	out, err := RunBrew(ctx, "trust", "--json=v1")
	if err != nil {
		if noTrustCommand(err) {
			return TrustList{Entries: []TrustEntry{}}, nil
		}
		return TrustList{}, err
	}
	return ParseTrust(out)
}

// noTrustCommand says whether the error is Homebrew not knowing `brew trust`.
func noTrustCommand(err error) bool {
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "unknown command") || strings.Contains(msg, "invalid usage: unknown")
}

// TrustArgs builds the brew command line that trusts (or stops trusting) one
// entry. The name is checked here so it can never be read as a flag, and so a
// formula, cask or command has to come with its tap.
func TrustArgs(trust bool, kind TrustKind, name string) ([]string, error) {
	if !slices.Contains(trustKinds, kind) {
		return nil, fmt.Errorf("don't know what to trust for %q: use tap, formula, cask or command", kind)
	}
	if err := ValidTrustName(name); err != nil {
		return nil, err
	}
	if LooksLikeRemote(name) {
		// A web address has no user/repo shape to check, and Homebrew
		// matches it against the entries it has stored.
		return []string{trustVerb(trust), "--" + string(kind), name}, nil
	}
	need := 1
	if kind != TrustTap {
		need = 2
	}
	if strings.Count(name, "/") < need {
		if kind == TrustTap {
			return nil, errors.New("a tap is named user/repo")
		}
		return nil, fmt.Errorf("a %s is named user/repo/%s, with the tap it is from", kind, kind)
	}
	return []string{trustVerb(trust), "--" + string(kind), name}, nil
}

func trustVerb(trust bool) string {
	if trust {
		return "trust"
	}
	return "untrust"
}
