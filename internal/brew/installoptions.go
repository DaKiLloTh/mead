package brew

import (
	"fmt"
	"slices"
	"strings"
)

// InstallOption is one brew flag mead lets a person (or an assistant) add to
// an install or reinstall. Flags come from this list and nowhere else, so
// nothing a person types, and nothing an assistant sends, ever becomes an
// argument by itself.
type InstallOption struct {
	// ID is the flag without its dashes, such as "build-from-source".
	ID string `json:"id"`
	// Flag is what goes on brew's command line.
	Flag string `json:"flag"`
	// Risk is "build" for a flag that compiles software on this Mac (it runs
	// the formula's build script and needs compiler tools), "unsupported"
	// for one Homebrew itself says is for its own development, or "".
	Risk string `json:"risk,omitempty"`
	// NeedsHead means it only applies to a formula that has a HEAD version,
	// which brew info says. The frontend asks; brew refuses it otherwise.
	NeedsHead bool `json:"needsHead,omitempty"`
	// Conflicts are the IDs of options brew refuses together with this one,
	// so a screen can turn them off instead of failing the install.
	Conflicts []string `json:"conflicts,omitempty"`
}

// Options that carry a risk.
const (
	RiskBuild       = "build"
	RiskUnsupported = "unsupported"
)

// optionKinds says whether an option applies to formulae and to casks.
type optionKinds struct{ formula, cask bool }

type optionRule struct {
	InstallOption
	// formula and cask say which optionKinds take it, per command.
	install, reinstall optionKinds
}

// installOptions is checked against `brew help install` and
// `brew help reinstall` of Homebrew 7.0. --debug is left out on purpose: when
// a build fails it opens an interactive shell, and a job has no terminal to
// answer it in. --no-quarantine is gone from Homebrew 7, so it isn't offered.
var installOptions = []optionRule{
	{InstallOption: InstallOption{ID: "build-from-source", Flag: "--build-from-source", Risk: RiskBuild},
		install: optionKinds{true, false}, reinstall: optionKinds{true, false}},
	{InstallOption: InstallOption{ID: "head", Flag: "--HEAD", Risk: RiskBuild, NeedsHead: true},
		install: optionKinds{true, false}},
	{InstallOption: InstallOption{ID: "force-bottle", Flag: "--force-bottle"},
		install: optionKinds{true, false}, reinstall: optionKinds{true, false}},
	{InstallOption: InstallOption{ID: "skip-link", Flag: "--skip-link"},
		install: optionKinds{true, false}},
	{InstallOption: InstallOption{ID: "only-dependencies", Flag: "--only-dependencies"},
		install: optionKinds{true, false}},
	{InstallOption: InstallOption{ID: "ignore-dependencies", Flag: "--ignore-dependencies", Risk: RiskUnsupported},
		install: optionKinds{true, false}},
	{InstallOption: InstallOption{ID: "keep-tmp", Flag: "--keep-tmp"},
		install: optionKinds{true, false}, reinstall: optionKinds{true, false}},
	{InstallOption: InstallOption{ID: "overwrite", Flag: "--overwrite"},
		install: optionKinds{true, false}},
	{InstallOption: InstallOption{ID: "force", Flag: "--force"},
		install: optionKinds{true, true}, reinstall: optionKinds{true, false}},
	{InstallOption: InstallOption{ID: "adopt", Flag: "--adopt"},
		install: optionKinds{false, true}, reinstall: optionKinds{false, true}},
	{InstallOption: InstallOption{ID: "skip-cask-deps", Flag: "--skip-cask-deps"},
		install: optionKinds{false, true}, reinstall: optionKinds{false, true}},
	{InstallOption: InstallOption{ID: "verbose", Flag: "--verbose"},
		install: optionKinds{true, true}, reinstall: optionKinds{true, true}},
}

// optionConflicts are pairs brew refuses together, or that cancel each other.
var optionConflicts = [][2]string{
	{"build-from-source", "force-bottle"},
	{"head", "force-bottle"},
	{"force", "adopt"},
	{"only-dependencies", "ignore-dependencies"},
	{"only-dependencies", "skip-link"},
}

func (r optionRule) applies(command string, isCask bool) bool {
	k := r.install
	if command == "reinstall" {
		k = r.reinstall
	}
	if isCask {
		return k.cask
	}
	return k.formula
}

// OptionsFor lists the flags that can be added to "install" or "reinstall" of
// a formula or a cask. Other commands take none.
func OptionsFor(command string, isCask bool) []InstallOption {
	out := []InstallOption{}
	if command != "install" && command != "reinstall" {
		return out
	}
	for _, r := range installOptions {
		if r.applies(command, isCask) {
			o := r.InstallOption
			for _, c := range optionConflicts {
				other := ""
				if c[0] == o.ID {
					other = c[1]
				} else if c[1] == o.ID {
					other = c[0]
				}
				// Only a conflict with something offered here.
				if i := slices.IndexFunc(installOptions, func(r optionRule) bool { return r.ID == other }); i >= 0 && installOptions[i].applies(command, isCask) {
					o.Conflicts = append(o.Conflicts, other)
				}
			}
			out = append(out, o)
		}
	}
	return out
}

// normalizeOptionID lets "build_from_source" and "--build-from-source" mean
// "build-from-source", so an assistant's spelling doesn't matter.
func normalizeOptionID(id string) string {
	id = strings.ToLower(strings.TrimSpace(id))
	id = strings.TrimLeft(id, "-")
	return strings.ReplaceAll(id, "_", "-")
}

// OptionFlags checks the chosen options against the allow-list for this
// command and kind, and returns brew's flags in a fixed order. An unknown
// option, one that doesn't apply, or a pair brew refuses together is an error.
func OptionFlags(command string, isCask bool, ids []string) ([]string, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	if command != "install" && command != "reinstall" {
		return nil, fmt.Errorf("%s takes no options", command)
	}
	chosen := map[string]bool{}
	for _, raw := range ids {
		id := normalizeOptionID(raw)
		i := slices.IndexFunc(installOptions, func(r optionRule) bool { return r.ID == id })
		if i < 0 {
			return nil, fmt.Errorf("unknown option %q", raw)
		}
		if !installOptions[i].applies(command, isCask) {
			kind := "a formula"
			if isCask {
				kind = "a cask"
			}
			return nil, fmt.Errorf("%s doesn't apply to %s %s", installOptions[i].Flag, command, kind)
		}
		chosen[id] = true
	}
	for _, c := range optionConflicts {
		if chosen[c[0]] && chosen[c[1]] {
			return nil, fmt.Errorf("--%s and --%s can't be used together", flagOf(c[0]), flagOf(c[1]))
		}
	}
	flags := []string{}
	for _, r := range installOptions {
		if chosen[r.ID] {
			flags = append(flags, r.Flag)
		}
	}
	return flags, nil
}

func flagOf(id string) string {
	for _, r := range installOptions {
		if r.ID == id {
			return strings.TrimPrefix(r.Flag, "--")
		}
	}
	return id
}

// CleanOptionIDs is the chosen options as stored: normalised, without
// repeats, in the allow-list's order. It returns nil for none.
func CleanOptionIDs(command string, isCask bool, ids []string) ([]string, error) {
	if _, err := OptionFlags(command, isCask, ids); err != nil {
		return nil, err
	}
	var out []string
	for _, r := range installOptions {
		if slices.ContainsFunc(ids, func(id string) bool { return normalizeOptionID(id) == r.ID }) {
			out = append(out, r.ID)
		}
	}
	return out, nil
}

// CommandLine writes a brew command as a person would type it, quoting
// anything the shell would split, so what mead shows is exactly what runs.
func CommandLine(args []string) string {
	parts := []string{"brew"}
	for _, a := range args {
		parts = append(parts, shellQuote(a))
	}
	return strings.Join(parts, " ")
}

func shellQuote(s string) string {
	if s != "" && strings.IndexFunc(s, func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || strings.ContainsRune("-_./=@:+,~", r))
	}) < 0 {
		return s
	}
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}
