package brew

import (
	"cmp"
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// Providers finds the formulae that provide a command, such as imagemagick for
// "convert". A formula with the command's own name is left out, since searching
// already finds it.
//
// It reads the list Homebrew downloads on every update. `brew which-formula`
// reads the same file, but runs `brew update` first when it's a few minutes
// old, whatever HOMEBREW_NO_AUTO_UPDATE says.
func Providers(ctx context.Context, command string) ([]SearchResult, error) {
	command = strings.TrimSpace(command)
	if command == "" || strings.ContainsAny(command, " \t\n") {
		return []SearchResult{}, nil
	}
	list, err := executablesList(ctx)
	if err != nil {
		return nil, err
	}
	results := []SearchResult{}
	for _, name := range formulaeProviding(list, command) {
		results = append(results, SearchResult{Name: name})
	}
	enrichSearchResults(ctx, results)
	return results, nil
}

// CommandProviders finds the formulae that provide each command, spelled
// exactly, the most likely first. Unlike Providers it includes a formula with
// the command's own name.
func CommandProviders(ctx context.Context, commands []string) (map[string][]string, error) {
	list, err := executablesList(ctx)
	if err != nil {
		return nil, err
	}
	return commandProviders(list, commands), nil
}

func commandProviders(list string, commands []string) map[string][]string {
	found := make(map[string][]string, len(commands))
	for _, c := range commands {
		found[c] = []string{}
	}
	for line := range strings.Lines(list) {
		name, provided, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		name, _, _ = strings.Cut(name, "(")
		for _, c := range strings.Fields(provided) {
			if names, wanted := found[c]; wanted && !slices.Contains(names, name) {
				found[c] = append(names, name)
			}
		}
	}
	for command, names := range found {
		slices.SortFunc(names, func(a, b string) int {
			return cmp.Or(likelier(a == command, b == command), byLikelihood(a, b))
		})
	}
	return found
}

// likelier sorts true before false.
func likelier(a, b bool) int {
	switch {
	case a == b:
		return 0
	case a:
		return -1
	default:
		return 1
	}
}

// executablesList is Homebrew's list of the commands in each formula, or
// nothing if it hasn't been downloaded.
func executablesList(ctx context.Context) (string, error) {
	cache, err := RunBrew(ctx, "--cache")
	if err != nil {
		return "", err
	}
	raw, err := os.ReadFile(filepath.Join(strings.TrimSpace(cache), "api/internal/executables.txt"))
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	return string(raw), err
}

// byLikelihood puts the formula someone most likely wants first.
func byLikelihood(a, b string) int {
	return cmp.Or(
		strings.Count(a, "@")-strings.Count(b, "@"), // old versions last
		len(a)-len(b),
		strings.Compare(a, b),
	)
}

// formulaeProviding reads "formula:command command ..." lines. Older lists have
// the version after the name, as "formula(1.2):". The most likely match is first.
func formulaeProviding(list, command string) []string {
	names := []string{}
	for line := range strings.Lines(list) {
		name, commands, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		name, _, _ = strings.Cut(name, "(")
		if strings.EqualFold(name, command) {
			continue
		}
		if slices.ContainsFunc(strings.Fields(commands), func(c string) bool { return strings.EqualFold(c, command) }) {
			names = append(names, name)
		}
	}
	slices.SortFunc(names, byLikelihood)
	return names
}
