package setupcheck

import (
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
)

const (
	maxShadowDirs  = 12
	maxShadowNames = 20
)

// sourceOf says what a PATH folder belongs to.
func sourceOf(dir, prefix string) string {
	d := filepath.ToSlash(dir)
	for _, s := range []struct{ part, source string }{
		{"/.pyenv/", "pyenv"}, {"/.asdf/", "asdf"}, {"/.nvm/", "nvm"}, {"/.rbenv/", "rbenv"},
		{"/.nodenv/", "nodenv"}, {"/.cargo/", "cargo"}, {"/.sdkman/", "sdkman"},
		{"/miniconda", "conda"}, {"/anaconda", "conda"}, {"/miniforge", "conda"}, {"/mambaforge", "conda"}, {"/conda", "conda"},
	} {
		if strings.Contains(d+"/", s.part) {
			return s.source
		}
	}
	switch d {
	case "/opt/local/bin", "/opt/local/sbin":
		return "macports"
	case "/usr/bin", "/bin", "/usr/sbin", "/sbin":
		return "system"
	}
	if strings.HasSuffix(d, "/bin") && isFile(filepath.Join(filepath.Dir(d), "bin/brew")) && filepath.Dir(d) != prefix {
		return "otherBrew"
	}
	return "other"
}

// brewPrograms maps each program in Homebrew's bin folder to the formula
// whose keg it links into, from where the link leads. Anything that isn't a
// link into a Cellar is left out.
func brewPrograms(prefix string) map[string]string {
	out := map[string]string{}
	entries, err := os.ReadDir(filepath.Join(prefix, "bin"))
	if err != nil {
		return out
	}
	for _, e := range entries {
		if e.Type()&os.ModeSymlink == 0 {
			continue
		}
		target, err := os.Readlink(filepath.Join(prefix, "bin", e.Name()))
		if err != nil {
			continue
		}
		parts := strings.Split(filepath.ToSlash(target), "/")
		for i, part := range parts {
			if part == "Cellar" && i+1 < len(parts) {
				out[e.Name()] = parts[i+1]
				break
			}
		}
	}
	return out
}

func sameFile(a, b string) bool {
	ra, err1 := filepath.EvalSymlinks(a)
	rb, err2 := filepath.EvalSymlinks(b)
	return err1 == nil && err2 == nil && ra == rb
}

// checkShadow finds programs of Homebrew's that another folder earlier on the
// PATH answers to instead. extra are folders a profile adds, which come before
// Homebrew's.
func checkShadow(in Inputs, prefix string, path, extra []string) Check {
	c := Check{ID: CheckShadow, Status: StatusOK, Items: []string{}, Shadows: []Shadow{}, Commands: []Command{}}
	if prefix == "" {
		c.Status = StatusSkipped
		return c
	}
	bin := filepath.Join(prefix, "bin")
	i := slices.Index(path, bin)
	if i < 0 {
		// Not on the PATH at all: the shell check says so.
		c.Status = StatusSkipped
		c.Reason = "notOnPath"
		return c
	}
	progs := brewPrograms(prefix)
	type dirInfo struct {
		dir     string
		profile bool
	}
	dirs := []dirInfo{}
	for _, d := range extra {
		if !slices.Contains(path[:i], d) {
			dirs = append(dirs, dirInfo{d, true})
		}
	}
	for _, d := range path[:i] {
		dirs = append(dirs, dirInfo{d, false})
	}
	hidden := map[string]bool{}
	for _, d := range dirs {
		entries, err := os.ReadDir(d.dir)
		if err != nil {
			continue
		}
		sh := Shadow{Dir: d.dir, Source: sourceOf(d.dir, prefix), Names: []string{}, Formulae: []string{}, FromProfile: d.profile}
		for _, e := range entries {
			formula, ok := progs[e.Name()]
			if !ok || e.IsDir() || hidden[e.Name()] {
				continue
			}
			full := filepath.Join(d.dir, e.Name())
			if st, err := os.Stat(full); err != nil || st.IsDir() || st.Mode()&0o111 == 0 {
				continue
			}
			if sameFile(full, filepath.Join(bin, e.Name())) {
				continue
			}
			hidden[e.Name()] = true
			sh.Total++
			if len(sh.Names) < maxShadowNames {
				sh.Names = append(sh.Names, e.Name())
				sh.Formulae = append(sh.Formulae, formula)
			}
		}
		if sh.Total > 0 {
			sortPairs(sh.Names, sh.Formulae)
			c.Shadows = append(c.Shadows, sh)
		}
	}
	if len(c.Shadows) == 0 {
		return c
	}
	c.Status = StatusWarning
	if len(c.Shadows) > maxShadowDirs {
		c.Shadows = c.Shadows[:maxShadowDirs]
	}
	c.Commands = append(c.Commands, Command{Kind: "whichAll", Text: "which -a " + c.Shadows[0].Names[0]})
	return c
}

// sortPairs sorts names, keeping each formula with its name.
func sortPairs(names, formulae []string) {
	idx := make([]int, len(names))
	for i := range idx {
		idx[i] = i
	}
	sort.Slice(idx, func(a, b int) bool { return names[idx[a]] < names[idx[b]] })
	n2, f2 := make([]string, len(names)), make([]string, len(names))
	for i, j := range idx {
		n2[i], f2[i] = names[j], formulae[j]
	}
	copy(names, n2)
	copy(formulae, f2)
}
