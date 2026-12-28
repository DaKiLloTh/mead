package brew

import (
	"context"
	"encoding/json"
	"strings"
)

// PackageAvailability is what Homebrew says about a package on this Mac,
// before it's installed.
type PackageAvailability struct {
	// Missing is true when Homebrew has no formula or cask by that name.
	Missing  bool
	Disabled bool
	// NeedsArch is "arm64" or "x86_64" when a cask runs on only one.
	NeedsArch string
}

const (
	availChunk    = 80
	availMaxAsked = 60
)

// CheckAvailability asks Homebrew about core formulae and casks by short
// name, keyed "formula:name" and "cask:name" in lower case. A name that isn't
// in Homebrew's lists is asked about alone, since an alias or an old name
// installs fine but isn't listed; only a name brew can't resolve is missing.
func CheckAvailability(ctx context.Context, formulae, casks []string) (map[string]PackageAvailability, error) {
	out := map[string]PackageAvailability{}
	for _, group := range []struct {
		names []string
		cask  bool
	}{{formulae, false}, {casks, true}} {
		if len(group.names) == 0 {
			continue
		}
		listCmd, flag := "formulae", "--formula"
		if group.cask {
			listCmd, flag = "casks", "--cask"
		}
		listed, err := runBrewLines(ctx, listCmd)
		if err != nil {
			return nil, err
		}
		have := make(map[string]bool, len(listed))
		for _, n := range listed {
			have[strings.ToLower(n)] = true
		}
		var known, unknown []string
		for _, n := range group.names {
			if ValidName(n) != nil {
				continue
			}
			if have[strings.ToLower(n)] {
				known = append(known, n)
			} else {
				unknown = append(unknown, n)
			}
		}
		for i := 0; i < len(known); i += availChunk {
			end := min(i+availChunk, len(known))
			raw, err := RunBrew(ctx, append([]string{"info", "--json=v2", flag}, known[i:end]...)...)
			if err != nil {
				return nil, err
			}
			for k, v := range decodeAvailability([]byte(raw)) {
				out[k] = v
			}
		}
		for i, n := range unknown {
			key := availKey(n, group.cask)
			if i >= availMaxAsked {
				break
			}
			raw, err := RunBrew(ctx, "info", "--json=v2", flag, n)
			if err != nil {
				out[key] = PackageAvailability{Missing: true}
				continue
			}
			for k, v := range decodeAvailability([]byte(raw)) {
				out[k] = v
			}
			if _, ok := out[key]; !ok {
				// Found under another name, such as the one it was renamed to.
				out[key] = PackageAvailability{}
			}
		}
	}
	return out, nil
}

func availKey(name string, cask bool) string {
	if cask {
		return "cask:" + strings.ToLower(name)
	}
	return "formula:" + strings.ToLower(name)
}

// decodeAvailability reads `brew info --json=v2` for formulae and casks.
func decodeAvailability(data []byte) map[string]PackageAvailability {
	var raw struct {
		Formulae []map[string]any `json:"formulae"`
		Casks    []map[string]any `json:"casks"`
	}
	out := map[string]PackageAvailability{}
	if json.Unmarshal(data, &raw) != nil {
		return out
	}
	for _, f := range raw.Formulae {
		out[availKey(mGetString(f, "name"), false)] = PackageAvailability{Disabled: mGetBool(f, "disabled")}
	}
	for _, c := range raw.Casks {
		a := PackageAvailability{Disabled: mGetBool(c, "disabled")}
		if dep := mGetMap(c, "depends_on"); dep != nil {
			a.NeedsArch = caskArch(mGetArr(dep, "arch"))
		}
		out[availKey(mGetString(c, "token"), true)] = a
	}
	return out
}

// caskArch reads a cask's `depends_on arch`: strings such as "arm64", or
// objects such as {"type": "x86_64", "bits": 64}. It's empty unless every
// entry names the same CPU.
func caskArch(entries []any) string {
	arch := ""
	for _, e := range entries {
		name := ""
		switch v := e.(type) {
		case string:
			name = v
		case map[string]any:
			name = mGetString(v, "type")
		}
		switch strings.ToLower(name) {
		case "arm64", "arm", "aarch64":
			name = "arm64"
		case "x86_64", "intel", "amd64", "x64":
			name = "x86_64"
		default:
			return ""
		}
		if arch != "" && arch != name {
			return ""
		}
		arch = name
	}
	return arch
}
