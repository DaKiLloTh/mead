package projectscan

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"

	"mead/internal/brew"
	"mead/internal/setupcheck"
)

// Source is where a plan finds out about this Mac. Tests replace the pieces.
type Source struct {
	// Installed lists installed packages. Default: brew.ListInstalled.
	Installed func(context.Context) ([]brew.BrewPackage, error)
	// Formulae lists the names of the formulae Homebrew has, from what it has
	// on disk. Default: brew formulae.
	Formulae func(context.Context) ([]string, error)
	// Setup does the setup checks, for what hides Homebrew's programs on the PATH.
	Setup func(context.Context) setupcheck.Report
	// Home is the user's home folder.
	Home string
	// Find is where a command is, or "". Default: the PATH and the usual folders.
	Find func(prefix, command string) string
	// Exists says whether a folder exists.
	Exists func(path string) bool
}

func (s *Source) fill() {
	if s.Installed == nil {
		s.Installed = brew.ListInstalled
	}
	if s.Formulae == nil {
		s.Formulae = func(ctx context.Context) ([]string, error) {
			out, err := brew.RunBrew(ctx, "formulae")
			if err != nil {
				return nil, err
			}
			return strings.Fields(out), nil
		}
	}
	if s.Setup == nil {
		s.Setup = func(ctx context.Context) setupcheck.Report { return setupcheck.Load(ctx, setupcheck.Source{}) }
	}
	if s.Home == "" {
		s.Home, _ = os.UserHomeDir()
	}
	if s.Find == nil {
		home := s.Home
		s.Find = func(prefix, command string) string { return findCommand(prefix, home, command) }
	}
	if s.Exists == nil {
		s.Exists = func(p string) bool { info, err := os.Stat(p); return err == nil && info.IsDir() }
	}
}

// managerDirs are the folders version managers keep their versions in.
var managerDirs = map[string]string{
	".asdf": "asdf", ".nvm": "nvm", ".pyenv": "pyenv", ".rbenv": "rbenv", ".nodenv": "nodenv",
	".volta": "volta", ".rustup": "rustup", ".sdkman": "sdkman", ".fnm": "fnm", ".jenv": "jenv",
	".rvm": "rvm", ".tfenv": "tfenv", ".gvm": "gvm", ".local/share/mise": "mise", ".local/share/fnm": "fnm",
}

// shadowManagers maps the setup check's PATH group ids that are version
// managers to the manager id used in the catalog. Groups such as "other",
// "system", "cargo", "macports" and "otherBrew" are left out on purpose.
var shadowManagers = map[string]string{
	"pyenv": "pyenv", "asdf": "asdf", "nvm": "nvm", "rbenv": "rbenv", "nodenv": "nodenv",
	"sdkman": "sdkman", "conda": "conda",
}

// managerNames are the names shown for managers whose id is not how they are written.
var managerNames = map[string]string{"sdkman": "SDKMAN"}

// managerPrograms are the managers that are programs on the PATH.
var managerPrograms = []string{"mise", "asdf", "fnm", "volta", "pyenv", "rbenv", "nodenv", "rustup", "uv", "chruby", "jenv", "tfenv"}

// Load reads the project folder at path and says what this Mac has of it.
func Load(ctx context.Context, path string, s Source) (*Plan, error) {
	res, err := Scan(path)
	if err != nil {
		return nil, err
	}
	s.fill()
	env := Env{Installed: map[string]string{}}
	if pkgs, err := s.Installed(ctx); err == nil {
		for _, p := range pkgs {
			if !p.IsCask {
				env.Installed[p.Name] = p.InstalledVersion
			}
		}
	}
	if names, err := s.Formulae(ctx); err == nil && len(names) > 0 {
		set := make(map[string]bool, len(names))
		for _, n := range names {
			set[n] = true
		}
		env.Exists = func(name string) bool { return set[name] }
	}
	report := s.Setup(ctx)
	env.Prefix = report.Prefix
	env.Found = func(command string) string { return s.Find(report.Prefix, command) }
	managers := map[string]bool{}
	for _, c := range report.Checks {
		if c.ID != setupcheck.CheckShadow {
			continue
		}
		for _, sh := range c.Shadows {
			env.Shadows = append(env.Shadows, Shadow{Source: sh.Source, Formulae: sh.Formulae})
			// Only a real version manager counts. The other sources
			// (system, other, cargo, MacPorts, another Homebrew) are not.
			if name, ok := shadowManagers[sh.Source]; ok {
				managers[name] = true
			}
		}
	}
	for dir, name := range managerDirs {
		if s.Home != "" && s.Exists(filepath.Join(s.Home, dir)) {
			managers[name] = true
		}
	}
	for _, m := range managerPrograms {
		if s.Find(report.Prefix, m) != "" {
			managers[m] = true
		}
	}
	for m := range managers {
		env.Managers = append(env.Managers, m)
	}
	sort.Strings(env.Managers)
	return Build(res, env), nil
}

// findCommand looks on the PATH, then in Homebrew's folders and the user's
// usual ones, because an app opened from the Dock has a short PATH. It never
// runs what it finds.
func findCommand(prefix, home, command string) string {
	if path, err := exec.LookPath(command); err == nil && filepath.IsAbs(path) {
		return path
	}
	dirs := []string{"/opt/homebrew/bin", "/usr/local/bin"}
	if prefix != "" {
		dirs = append([]string{filepath.Join(prefix, "bin")}, dirs...)
	}
	if home != "" {
		dirs = append(dirs, filepath.Join(home, ".local/bin"), filepath.Join(home, ".cargo/bin"), filepath.Join(home, ".volta/bin"), filepath.Join(home, ".local/share/mise/shims"), filepath.Join(home, ".asdf/shims"))
	}
	for _, dir := range dirs {
		p := filepath.Join(dir, command)
		if info, err := os.Stat(p); err == nil && !info.IsDir() && info.Mode()&0o111 != 0 {
			return p
		}
	}
	return ""
}
