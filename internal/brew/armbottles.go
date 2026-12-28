package brew

import (
	"context"
	"encoding/json"
	"strings"

	"mead/internal/platform"
)

// Whether a formula has a bottle that Homebrew would pour on a Mac.
const (
	// BottleYes means a bottle for this Mac (or one that works on any) exists.
	BottleYes = "bottle"
	// BottleSource means there is none, so installing builds it from source.
	BottleSource = "source"
)

// BottleStates says, for each formula Homebrew knows, whether installing it
// on m pours a bottle or builds from source. The answer is keyed by lower
// case name, and by any alias or old name too, so a name that was renamed
// still finds its answer. A formula Homebrew doesn't know has no entry. It
// only reads.
func BottleStates(ctx context.Context, m platform.Mac, formulae []string) (map[string]string, error) {
	out := map[string]string{}
	var names []string
	for _, n := range formulae {
		if ValidName(n) == nil {
			names = append(names, n)
		}
	}
	for i := 0; i < len(names); i += availChunk {
		chunk := names[i:min(i+availChunk, len(names))]
		raw, err := RunBrew(ctx, append([]string{"info", "--json=v2", "--formula"}, chunk...)...)
		if err != nil {
			// One name brew can't resolve fails the whole call, so ask alone.
			for j, n := range chunk {
				if j >= availMaxAsked {
					break
				}
				if one, err := RunBrew(ctx, "info", "--json=v2", "--formula", n); err == nil {
					mergeBottleStates(out, m, []byte(one))
				}
			}
			continue
		}
		mergeBottleStates(out, m, []byte(raw))
	}
	return out, nil
}

func mergeBottleStates(out map[string]string, m platform.Mac, data []byte) {
	var raw struct {
		Formulae []struct {
			Name     string   `json:"name"`
			Aliases  []string `json:"aliases"`
			OldNames []string `json:"oldnames"`
			Bottle   struct {
				Stable struct {
					Files map[string]struct {
						Cellar string `json:"cellar"`
					} `json:"files"`
				} `json:"stable"`
			} `json:"bottle"`
		} `json:"formulae"`
	}
	if json.Unmarshal(data, &raw) != nil {
		return
	}
	for _, f := range raw.Formulae {
		var bottles []Bottle
		for tag, file := range f.Bottle.Stable.Files {
			bottles = append(bottles, Bottle{Tag: tag, Cellar: file.Cellar})
		}
		state := BottleSource
		if usable(m, bottles) {
			state = BottleYes
		}
		for _, n := range append(append([]string{f.Name}, f.Aliases...), f.OldNames...) {
			out[strings.ToLower(n)] = state
		}
	}
}
