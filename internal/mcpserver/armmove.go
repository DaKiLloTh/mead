package mcpserver

import (
	"context"
	"fmt"

	"mead/internal/armmove"
	"mead/internal/brew"
	"mead/internal/setupcheck"
	"mead/internal/store"
)

// PlanArmMove is the read tool for an Intel Homebrew left in /usr/local on an
// Apple Silicon Mac.
const PlanArmMove = "plan_arm_move"

// maxArmNames is how many names of each kind an answer lists.
const maxArmNames = 150

// ArmMoveAnswer is what a move from an Intel Homebrew to the Apple Silicon one
// would involve. It lists names only.
type ArmMoveAnswer struct {
	// AppleSilicon is false on an Intel Mac, where there is nothing to move.
	AppleSilicon bool `json:"appleSilicon"`
	// IntelHomebrew is true when one is installed in IntelPrefix.
	IntelHomebrew bool   `json:"intelHomebrew"`
	IntelPrefix   string `json:"intelPrefix,omitempty"`
	// MeadUses is the Homebrew mead and its tools use; TerminalRuns is the
	// one a terminal runs first. They differ when the PATH puts the other one first.
	MeadUses     string `json:"meadUses,omitempty"`
	TerminalRuns string `json:"terminalRuns,omitempty"`
	// AppleSiliconHomebrewReady is true when mead uses the Homebrew in /opt/homebrew.
	AppleSiliconHomebrewReady bool `json:"appleSiliconHomebrewReady"`

	// Formulae are the ones installed on purpose, which a move installs again.
	// Dependencies counts the rest, which Homebrew brings along.
	Formulae     []string `json:"formulae"`
	Casks        []string `json:"casks"`
	Taps         []string `json:"taps"`
	Dependencies int      `json:"dependencies"`

	// ToInstall, AlreadyHere and Skipped are what installing them with the
	// Apple Silicon Homebrew would do. They are empty until it is ready.
	ToInstall   []string `json:"toInstall"`
	AlreadyHere []string `json:"alreadyHere"`
	Skipped     []string `json:"skipped"`
	TapsToAdd   []string `json:"tapsToAdd"`
	PlanProblem string   `json:"planProblem,omitempty"`
	// WithArm64Bottle formulae install quickly. BuildFromSource ones have no
	// bottle for this Mac and compile.
	WithArm64Bottle int      `json:"withArm64Bottle"`
	BuildFromSource []string `json:"buildFromSource"`

	// CommandsForUser are for the user to run in Terminal: the Apple Silicon
	// installer when it is missing, and the Intel uninstall (which needs sudo).
	// They are not for an assistant to run.
	CommandsForUser []setupcheck.Command `json:"commandsForUser"`
	// ShellLinesToRemove are profile lines that name the Intel Homebrew, and
	// ShellLineToAdd is the one for the Apple Silicon Homebrew.
	ShellLinesToRemove []string `json:"shellLinesToRemove"`
	ShellLineToAdd     string   `json:"shellLineToAdd,omitempty"`
	Truncated          bool     `json:"truncated,omitempty"`
	// Next says what the user does in mead, because installing is theirs to approve.
	Next string `json:"next"`
}

func capNames(in []string, truncated *bool) []string {
	if len(in) > maxArmNames {
		*truncated = true
		return in[:maxArmNames]
	}
	if in == nil {
		return []string{}
	}
	return in
}

// armMoveAnswer shortens a report to what an assistant needs.
func armMoveAnswer(r *armmove.Report) *ArmMoveAnswer {
	a := &ArmMoveAnswer{
		AppleSilicon: r.Applicable, IntelHomebrew: r.Detected, IntelPrefix: r.Prefix,
		Formulae: []string{}, Casks: []string{}, Taps: []string{}, ToInstall: []string{}, AlreadyHere: []string{},
		Skipped: []string{}, TapsToAdd: []string{}, BuildFromSource: []string{}, CommandsForUser: []setupcheck.Command{},
		ShellLinesToRemove: []string{},
	}
	if !r.Applicable {
		a.Next = "This is not an Apple Silicon Mac, so there is no Intel Homebrew to move."
		return a
	}
	if !r.Detected {
		a.IntelPrefix = ""
		a.Next = "There is no Intel Homebrew in " + r.Prefix + ", so nothing needs moving."
		return a
	}
	a.MeadUses, a.TerminalRuns, a.AppleSiliconHomebrewReady = r.Brew, r.PathBrew, r.Ready
	var cut bool
	for _, f := range r.Formulae {
		if f.OnRequest {
			a.Formulae = append(a.Formulae, f.Name)
		}
	}
	for _, c := range r.Casks {
		a.Casks = append(a.Casks, c.Name)
	}
	a.Dependencies = r.Dependencies
	a.Taps = capNames(r.Taps, &cut)
	a.Formulae, a.Casks = capNames(a.Formulae, &cut), capNames(a.Casks, &cut)
	if p := r.Plan; p != nil {
		for _, it := range p.Install {
			a.ToInstall = append(a.ToInstall, it.Name)
		}
		for _, it := range p.Present {
			a.AlreadyHere = append(a.AlreadyHere, it.Name)
		}
		for _, it := range p.Skipped {
			a.Skipped = append(a.Skipped, it.Name+" ("+it.Reason+")")
		}
		a.TapsToAdd = append(a.TapsToAdd, p.TapsToAdd...)
	}
	a.PlanProblem = r.PlanError
	for _, b := range r.Bottles {
		if b.State == brew.BottleSource {
			a.BuildFromSource = append(a.BuildFromSource, b.Name)
		} else {
			a.WithArm64Bottle++
		}
	}
	a.ToInstall, a.AlreadyHere = capNames(a.ToInstall, &cut), capNames(a.AlreadyHere, &cut)
	a.Skipped, a.TapsToAdd = capNames(a.Skipped, &cut), capNames(a.TapsToAdd, &cut)
	a.BuildFromSource = capNames(a.BuildFromSource, &cut)
	a.Truncated = cut
	a.CommandsForUser = append(a.CommandsForUser, toSetupCommands(r.Commands)...)
	for _, l := range r.ShellRemove {
		a.ShellLinesToRemove = append(a.ShellLinesToRemove, fmt.Sprintf("%s:%d: %s", l.File, l.Number, l.Text))
	}
	if !r.ShellAdd.Present {
		a.ShellLineToAdd = r.ShellAdd.Line + "  (in " + r.ShellAdd.File + ")"
	}
	switch {
	case !r.Ready:
		a.Next = "The Apple Silicon Homebrew isn't the one mead uses yet. The user installs it with the command given (an administrator's password is asked), then reopens mead."
	default:
		a.Next = "The user opens mead, Maintenance, Move to Apple Silicon, reviews the preview and approves the install. Removing the Intel Homebrew is a command for the user to run in Terminal."
	}
	return a
}

func toSetupCommands(in []armmove.Command) []setupcheck.Command {
	out := make([]setupcheck.Command, len(in))
	for i, c := range in {
		out[i] = setupcheck.Command{Kind: c.Kind, Text: c.Text}
	}
	return out
}

// PlanArmMove looks for an Intel Homebrew left in /usr/local and says what a
// move to the Apple Silicon one would involve. It only reads.
func (r *Real) PlanArmMove(ctx context.Context) (*ArmMoveAnswer, error) {
	src := armmove.Source{Mine: func() store.UserData { return r.data() }}
	if r.ArmSource != nil {
		src = r.ArmSource(src)
	}
	rep := armmove.Load(ctx, src)
	return armMoveAnswer(&rep), nil
}
