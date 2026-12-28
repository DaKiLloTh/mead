package setupcheck

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"mead/internal/brew"
	"mead/internal/platform"
	"mead/internal/procgroup"
)

// shellTimeout is how long to wait for a login shell to say its PATH.
const shellTimeout = 4 * time.Second

// runCommand runs a program and returns what it printed. Tests replace it.
var runCommand = func(ctx context.Context, env []string, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Env = env
	procgroup.Bound(cmd, time.Second)
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return "", err
	}
	return out.String(), nil
}

// LoginPath is the PATH a login shell has. A mead started from the Dock or
// Finder has a short PATH of its own, so the shell is asked: once, as a login
// shell (-l) that runs a single command and not as an interactive one, so the
// profile files meant for a terminal's prompt (.zshrc) aren't run. If that
// fails it gives fallback.
func LoginPath(ctx context.Context, shell, fallback string) string {
	if shell == "" {
		return fallback
	}
	ctx, cancel := context.WithTimeout(ctx, shellTimeout)
	defer cancel()
	script := `printf '%s' "$PATH"`
	if filepath.Base(shell) == "fish" {
		script = `string join : $PATH`
	}
	out, err := runCommand(ctx, os.Environ(), shell, "-l", "-c", script)
	out = strings.TrimSpace(out)
	if err != nil || out == "" {
		return fallback
	}
	// A profile can print before the PATH; the last line is the answer.
	if i := strings.LastIndex(out, "\n"); i >= 0 {
		out = out[i+1:]
	}
	return out
}

func groupNames(ctx context.Context) []string {
	out, err := runCommand(ctx, os.Environ(), "id", "-Gn")
	if err != nil {
		return nil
	}
	return strings.Fields(out)
}

// Options are what Real needs from the app.
type Options struct {
	// BrewPath is the brew mead uses, or empty if it isn't found.
	BrewPath   string
	Casks      []Cask
	CaskAppDir string
	// GOOS, Arch and Candidates stand in for this machine's, in tests. Empty
	// means ask the system.
	GOOS, Arch string
	Candidates []string
}

// Real checks this Mac.
func Real(ctx context.Context, o Options) Report {
	home, _ := os.UserHomeDir()
	in := Inputs{
		GOOS: runtime.GOOS, Arch: platform.CurrentMac().Arch, Home: home, Candidates: brew.BrewCandidates(home),
		Shell: os.Getenv("SHELL"), BrewPath: o.BrewPath, Casks: o.Casks, CaskAppDir: o.CaskAppDir,
		UID: os.Getuid(), Groups: groupNames(ctx),
	}
	if o.GOOS != "" {
		in.GOOS = o.GOOS
	}
	if o.Arch != "" {
		in.Arch = o.Arch
	}
	if o.Candidates != nil {
		in.Candidates = o.Candidates
	}
	if u, err := user.Current(); err == nil {
		in.User = u.Username
	}
	in.GIDs, _ = os.Getgroups()
	in.GIDs = append(in.GIDs, os.Getgid())
	in.Path = LoginPath(ctx, in.Shell, os.Getenv("PATH"))
	return Run(in)
}

// Source is where Load gets what it needs. A zero value uses Homebrew and this
// Mac; tests fill in what they replace.
type Source struct {
	// BrewPath finds brew. Its error means Homebrew isn't there.
	BrewPath func() (string, error)
	// Installed lists installed packages, to find casks that need a password.
	Installed  func(context.Context) ([]brew.BrewPackage, error)
	CaskAppDir string
	// Run does the checks.
	Run func(context.Context, Options) Report
}

// installerPrefix is how brew.ParseCaskArtifacts labels a package installer.
const installerPrefix = "Installer package:"

// Load checks this Mac. Looking for brew is never cached, so Homebrew that was
// installed a moment ago is found.
func Load(ctx context.Context, s Source) Report {
	if s.BrewPath == nil {
		s.BrewPath = brew.ResolveBrewPath
	}
	if s.Installed == nil {
		s.Installed = brew.ListInstalled
	}
	if s.Run == nil {
		s.Run = Real
	}
	o := Options{CaskAppDir: s.CaskAppDir}
	if p, err := s.BrewPath(); err == nil {
		o.BrewPath = p
		if pkgs, err := s.Installed(ctx); err == nil {
			for _, p := range pkgs {
				if p.IsCask {
					o.Casks = append(o.Casks, Cask{Name: p.Name, Pkg: hasInstaller(p.Artifacts)})
				}
			}
		}
	}
	return s.Run(ctx, o)
}

func hasInstaller(artifacts []string) bool {
	for _, a := range artifacts {
		if strings.HasPrefix(a, installerPrefix) {
			return true
		}
	}
	return false
}
