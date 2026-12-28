package installpreview

import (
	"encoding/json"
	"strconv"
	"strings"
)

// formulaInfo is the part of `brew info --json=v2` for a formula that a
// preview reads.
type formulaInfo struct {
	Name     string   `json:"name"`
	FullName string   `json:"full_name"`
	Tap      string   `json:"tap"`
	Aliases  []string `json:"aliases"`
	OldNames []string `json:"oldnames"`
	Versions struct {
		Stable string `json:"stable"`
		// Head is "HEAD" when the formula has a head spec, else null.
		Head *string `json:"head"`
	} `json:"versions"`
	Revision   int  `json:"revision"`
	Deprecated bool `json:"deprecated"`
	Disabled   bool `json:"disabled"`
	Bottle     struct {
		Stable struct {
			Rebuild int    `json:"rebuild"`
			RootURL string `json:"root_url"`
			Files   map[string]struct {
				URL    string `json:"url"`
				SHA256 string `json:"sha256"`
			} `json:"files"`
		} `json:"stable"`
	} `json:"bottle"`
}

func (f formulaInfo) names() []string {
	out := []string{f.Name, f.FullName}
	out = append(out, f.Aliases...)
	return append(out, f.OldNames...)
}

// pkgVersion is the version with its revision, as brew writes it: 1.2_1.
func (f formulaInfo) pkgVersion() string {
	if f.Revision > 0 {
		return f.Versions.Stable + "_" + strconv.Itoa(f.Revision)
	}
	return f.Versions.Stable
}

// caskInfo is the part of `brew info --json=v2` for a cask that a preview
// reads.
type caskInfo struct {
	Token      string            `json:"token"`
	FullToken  string            `json:"full_token"`
	Tap        string            `json:"tap"`
	OldTokens  []string          `json:"old_tokens"`
	Version    string            `json:"version"`
	URL        string            `json:"url"`
	URLSpecs   map[string]any    `json:"url_specs"`
	Artifacts  []json.RawMessage `json:"artifacts"`
	Deprecated bool              `json:"deprecated"`
	Disabled   bool              `json:"disabled"`
}

func (c caskInfo) names() []string {
	return append([]string{c.Token, c.FullToken}, c.OldTokens...)
}

// adminReason says what makes installing this cask ask for an
// administrator's password, or "" when nothing does.
func (c caskInfo) adminReason() string {
	reason := ""
	for _, raw := range c.Artifacts {
		var one map[string]json.RawMessage
		if json.Unmarshal(raw, &one) != nil {
			continue
		}
		if _, ok := one["pkg"]; ok {
			return "pkg"
		}
		if installer, ok := one["installer"]; ok && strings.Contains(strings.ReplaceAll(string(installer), " ", ""), `"sudo":true`) {
			reason = "installer script"
		}
	}
	return reason
}

// downloadURL is where the cask's download can be sized, or "" and why not.
func (c caskInfo) downloadURL() (string, string) {
	if c.URL == "" {
		return "", "the cask doesn't give a download address"
	}
	if !strings.HasPrefix(c.URL, "https://") && !strings.HasPrefix(c.URL, "http://") {
		return "", "the cask's download isn't a web address"
	}
	for _, key := range []string{"cookies", "header", "headers", "data", "using", "user_agent"} {
		if v, ok := c.URLSpecs[key]; ok && v != nil && v != "" {
			return "", "the download needs special handling, so mead can't ask its size"
		}
	}
	return c.URL, ""
}
