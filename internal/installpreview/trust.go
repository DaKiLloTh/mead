package installpreview

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
)

// trustList is what `brew trust --json=v1` lists as trusted.
type trustList struct {
	Taps     []string `json:"taps"`
	Formulae []string `json:"formulae"`
	Casks    []string `json:"casks"`
}

func (p *Previewer) loadTrust(ctx context.Context) (trustList, error) {
	out, err := p.Brew(ctx, "trust", "--json=v1")
	if err != nil {
		return trustList{}, err
	}
	var t trustList
	if err := json.Unmarshal([]byte(out), &t); err != nil {
		return trustList{}, err
	}
	return t, nil
}

func hasFold(list []string, s string) bool {
	return slices.ContainsFunc(list, func(e string) bool { return strings.EqualFold(e, s) })
}

// isOfficialTap says whether a tap is Homebrew's own.
func isOfficialTap(tap string) bool {
	return strings.HasPrefix(strings.ToLower(tap), "homebrew/")
}

// trustFor says whether Homebrew will load an item's tap. Homebrew's own
// taps are official, and any other has to have been trusted with brew trust.
func trustFor(it Item, t trustList, err error) Trust {
	switch {
	case it.Error != "":
		return Trust{State: TrustUnknown, Reason: it.Error}
	case isOfficialTap(it.Tap):
		return Trust{State: TrustOfficial}
	case it.Tap == "":
		return Trust{State: TrustUnknown, Reason: "Homebrew didn't say which tap it's from"}
	case err != nil:
		return Trust{State: TrustUnknown, Reason: "Homebrew didn't list its trusted taps (tap trust needs Homebrew 6 or newer)"}
	}
	list := t.Formulae
	if it.IsCask {
		list = t.Casks
	}
	if hasFold(t.Taps, it.Tap) || (it.FullName != "" && hasFold(list, it.FullName)) {
		return Trust{State: TrustTrusted}
	}
	return Trust{State: TrustUntrusted}
}
