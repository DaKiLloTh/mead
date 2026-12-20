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
	cache, err := RunBrew(ctx, "--cache")
	if err != nil {
		return nil, err
	}
	raw, err := os.ReadFile(filepath.Join(strings.TrimSpace(cache), "api/internal/executables.txt"))
	if errors.Is(err, fs.ErrNotExist) {
		return []SearchResult{}, nil
	}
	if err != nil {
		return nil, err
	}
	results := []SearchResult{}
	for _, name := range formulaeProviding(string(raw), command) {
		results = append(results, SearchResult{Name: name})
	}
	enrichSearchResults(ctx, results)
	return results, nil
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
	slices.SortFunc(names, func(a, b string) int {
		return cmp.Or(
			strings.Count(a, "@")-strings.Count(b, "@"), // old versions last
			len(a)-len(b),
			strings.Compare(a, b),
		)
	})
	return names
}
