// Package armmove helps with an Intel Homebrew that is still in /usr/local on
// an Apple Silicon Mac. It finds it, lists what it holds, works out what
// installing the same things with the Apple Silicon Homebrew in /opt/homebrew
// would do (which have arm64 bottles and which would build from source), and
// gives the commands to remove the old one and the shell lines to change.
//
// It only reads. Installing is the app's job and always asks first; removing
// the old Homebrew is never done by mead: the uninstall script needs sudo, so
// the commands are for the user to run in Terminal.
package armmove

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"mead/internal/brew"
	"mead/internal/dryrun"
	"mead/internal/intelbrew"
	"mead/internal/move"
	"mead/internal/platform"
	"mead/internal/setupcheck"
	"mead/internal/store"
)

// Titles of the commands, which the frontend labels.
const (
	CmdInstallBrew      = "installBrew"
	CmdUninstallPreview = "uninstallPreview"
	CmdUninstall        = "uninstall"
)

const installScript = `/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"`

// uninstallScript is Homebrew's own uninstaller. --path names the prefix to
// remove, so it can't pick the Apple Silicon Homebrew instead.
func uninstallScript(prefix string) string {
	return `/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/uninstall.sh)" -- --path=` + shellQuote(prefix)
}

// shellQuote quotes a path for pasting into a shell, only when it needs it.
func shellQuote(s string) string {
	if !strings.ContainsAny(s, " \t'\"$`\\!*?&;|<>()[]{}#~") {
		return s
	}
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}

// PrefixEnv names the folder to look for an Intel Homebrew in, instead of
// /usr/local. Tests and demos set it to a fake one; it only changes where
// mead reads.
//
// Like MEAD_DRY_RUN, only the server build and go test honour it. The shipped
// app ignores it, because the prefix ends up in a command the user copies.
const PrefixEnv = "MEAD_INTEL_PREFIX"

// DefaultPrefix is where to look for an Intel Homebrew.
func DefaultPrefix() string {
	if p := os.Getenv(PrefixEnv); dryrun.Honoured() && filepath.IsAbs(p) {
		return filepath.Clean(p)
	}
	return intelbrew.Prefix
}

// Command is something to copy and run by hand.
type Command struct {
	Kind string `json:"kind"`
	Text string `json:"text"`
}

// Bottle says whether an installed formula would be poured from a bottle.
type Bottle struct {
	Name string `json:"name"`
	// State is brew.BottleYes or brew.BottleSource.
	State string `json:"state"`
}

// ShellAdd is the line that sets the Apple Silicon Homebrew up, and its file.
type ShellAdd struct {
	Line string `json:"line"`
	File string `json:"file"`
	// Present is true when a profile already has it.
	Present bool `json:"present"`
}

// Report is what is known about the Intel Homebrew.
type Report struct {
	// Applicable is true on an Apple Silicon Mac.
	Applicable bool `json:"applicable"`
	// Detected is true when an Intel Homebrew is installed in Prefix.
	Detected bool   `json:"detected"`
	Prefix   string `json:"prefix"`
	// Formulae are all that the Intel Homebrew has, and the ones installed on
	// purpose (OnRequest) are what a Brewfile lists. The rest are dependencies.
	Formulae     []intelbrew.Formula `json:"formulae"`
	Casks        []intelbrew.Cask    `json:"casks"`
	Taps         []string            `json:"taps"`
	Dependencies int                 `json:"dependencies"`
	// Brewfile is what to install with the Apple Silicon Homebrew.
	Brewfile string `json:"brewfile"`

	// Brew and BrewPrefix are the Homebrew mead uses. PathBrew is the one a
	// terminal runs first.
	Brew         string `json:"brew"`
	BrewPrefix   string `json:"brewPrefix"`
	PathBrew     string `json:"pathBrew"`
	NativePrefix string `json:"nativePrefix"`
	// Ready is true when mead uses the Apple Silicon Homebrew, so an install
	// goes to the right place. When it isn't, mead uses the Intel one or
	// none, and Commands has the installer to run first.
	Ready bool `json:"ready"`
	// UsingIntel is true when mead's own Homebrew is the Intel one.
	UsingIntel bool `json:"usingIntel"`
	// TerminalIntel is true when a terminal runs the Intel brew first.
	TerminalIntel bool `json:"terminalIntel"`

	// Plan is what installing the Brewfile with the Apple Silicon Homebrew
	// would do. It is nil unless Ready.
	Plan *move.Plan `json:"plan"`
	// PlanError says why there is no plan, when asking Homebrew failed.
	PlanError string `json:"planError,omitempty"`
	// Bottles has an entry for each formula the plan installs.
	Bottles []Bottle `json:"bottles"`
	// BuildFromSource counts the Bottles that are brew.BottleSource.
	BuildFromSource int `json:"buildFromSource"`

	// Commands are for the user to run in Terminal: the Apple Silicon
	// installer when it is missing, and the Intel uninstall (a preview, then
	// the real one).
	Commands []Command `json:"commands"`
	// ShellRemove are profile lines that name the Intel Homebrew.
	ShellRemove []setupcheck.FileLine `json:"shellRemove"`
	ShellAdd    ShellAdd              `json:"shellAdd"`
}

// Source is where Load gets what it needs. A zero value uses this Mac.
type Source struct {
	// Arch is this Mac's CPU, "arm64" or "x86_64".
	Arch string
	GOOS string
	// Prefix is where the Intel Homebrew is, and NativePrefix where the
	// Apple Silicon one is.
	Prefix, NativePrefix string
	Home, Shell          string
	// Mac is this Mac, for bottle tags.
	Mac platform.Mac
	// Version is mead's version, for the Brewfile's manifest.
	Version string
	// Setup says how Homebrew is set up here.
	Setup func(ctx context.Context) setupcheck.Report
	// Mine is mead's data, which the plan reads.
	Mine func() store.UserData
	// Plan works out what installing a Brewfile would do with mead's Homebrew.
	Plan func(ctx context.Context, b *move.Bundle) (move.Plan, error)
	// Bottles says which formulae have a bottle for this Mac.
	Bottles func(ctx context.Context, formulae []string) (map[string]string, error)
}

func (s *Source) fill() {
	if s.GOOS == "" {
		s.GOOS = "darwin"
	}
	if s.Arch == "" {
		s.Mac = platform.CurrentMac()
		s.Arch = s.Mac.Arch
	}
	if s.Mac.Arch == "" {
		s.Mac = platform.Mac{Arch: s.Arch, Major: s.Mac.Major}
	}
	if s.Prefix == "" {
		s.Prefix = DefaultPrefix()
	}
	if s.NativePrefix == "" {
		s.NativePrefix = intelbrew.ArmPrefix
	}
	if s.Shell == "" {
		s.Shell = os.Getenv("SHELL")
	}
	if s.Home == "" {
		s.Home = home()
	}
	if s.Setup == nil {
		s.Setup = func(ctx context.Context) setupcheck.Report { return setupcheck.Load(ctx, setupcheck.Source{}) }
	}
	if s.Mine == nil {
		s.Mine = func() store.UserData { return store.UserData{} }
	}
	if s.Plan == nil {
		s.Plan = func(ctx context.Context, b *move.Bundle) (move.Plan, error) {
			return move.PlanHere(ctx, b, s.Mine(), move.ThisArch("arm64"))
		}
	}
	if s.Bottles == nil {
		mac := s.Mac
		s.Bottles = func(ctx context.Context, names []string) (map[string]string, error) {
			return brew.BottleStates(ctx, mac, names)
		}
	}
}

// Bundle is the Intel Homebrew's Brewfile as a bundle to plan.
func Bundle(s intelbrew.Scan, version string) *move.Bundle {
	return &move.Bundle{Brewfile: s.Brewfile(), Manifest: move.NewManifest(version, "x86_64", false)}
}

// Load looks at this Mac. It only reads, and it never runs the Intel brew.
func Load(ctx context.Context, s Source) Report {
	s.fill()
	r := Report{
		Prefix: s.Prefix, NativePrefix: s.NativePrefix, Formulae: []intelbrew.Formula{}, Casks: []intelbrew.Cask{},
		Taps: []string{}, Bottles: []Bottle{}, Commands: []Command{}, ShellRemove: []setupcheck.FileLine{},
	}
	if s.GOOS != "darwin" || s.Arch != "arm64" {
		return r
	}
	r.Applicable = true
	scan := intelbrew.Read(s.Prefix)
	if !scan.Found {
		return r
	}
	r.Detected = true
	r.Formulae, r.Casks, r.Taps = scan.Formulae, scan.Casks, scan.Taps
	r.Dependencies = len(scan.Formulae) - len(scan.OnRequest())
	r.Brewfile = scan.Brewfile()

	setup := s.Setup(ctx)
	r.Brew, r.BrewPrefix, r.PathBrew = setup.Brew, setup.Prefix, setup.PathBrew
	r.UsingIntel = r.BrewPrefix == s.Prefix
	r.TerminalIntel = r.PathBrew != "" && filepath.Dir(filepath.Dir(r.PathBrew)) == s.Prefix
	r.Ready = r.BrewPrefix == s.NativePrefix
	if !r.Ready {
		r.Commands = append(r.Commands, Command{Kind: CmdInstallBrew, Text: installScript})
	} else {
		r.fillPlan(ctx, s, scan)
	}
	r.Commands = append(r.Commands,
		Command{Kind: CmdUninstallPreview, Text: uninstallScript(s.Prefix) + " --dry-run"},
		Command{Kind: CmdUninstall, Text: uninstallScript(s.Prefix)},
	)

	r.ShellRemove = setupcheck.ProfileLines(s.Shell, s.Home, s.Prefix+"/bin/brew", s.Prefix+"/Homebrew")
	line, file := setupcheck.ShellLine(s.GOOS, s.Shell, s.NativePrefix)
	r.ShellAdd = ShellAdd{Line: line, File: file}
	r.ShellAdd.Present = len(setupcheck.ProfileLines(s.Shell, s.Home, s.NativePrefix+"/bin/brew")) > 0
	return r
}

func (r *Report) fillPlan(ctx context.Context, s Source, scan intelbrew.Scan) {
	plan, err := s.Plan(ctx, Bundle(scan, s.Version))
	if err != nil {
		r.PlanError = err.Error()
		return
	}
	r.Plan = &plan
	var core []string
	for _, it := range plan.Install {
		if !it.Cask && it.Tap == "" {
			core = append(core, it.Name)
		}
	}
	if len(core) == 0 {
		return
	}
	states, err := s.Bottles(ctx, core)
	if err != nil {
		return
	}
	for _, n := range core {
		state, ok := states[strings.ToLower(n)]
		if !ok {
			continue
		}
		r.Bottles = append(r.Bottles, Bottle{Name: n, State: state})
		if state == brew.BottleSource {
			r.BuildFromSource++
		}
	}
	slices.SortFunc(r.Bottles, func(a, b Bottle) int { return strings.Compare(a.Name, b.Name) })
}

func home() string {
	h, _ := os.UserHomeDir()
	return h
}
