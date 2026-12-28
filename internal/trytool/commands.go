package trytool

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// knownCommands are formulae whose program has another name than the formula,
// for a formula that isn't installed yet, so its programs can't be read.
var knownCommands = map[string]string{
	"ripgrep": "rg", "ripgrep-all": "rga", "httpie": "http", "the_silver_searcher": "ag",
	"git-delta": "delta", "difftastic": "difft", "neovim": "nvim", "helix": "hx",
	"python": "python3", "openjdk": "java", "rust": "rustc", "maven": "mvn",
	"coreutils": "gls", "gnu-sed": "gsed", "gnu-tar": "gtar", "gnu-which": "gwhich", "grep": "ggrep",
	"findutils": "gfind", "gawk": "gawk", "make": "gmake", "libtool": "glibtool",
	"imagemagick": "magick", "awscli": "aws", "azure-cli": "az", "google-cloud-sdk": "gcloud",
	"kubernetes-cli": "kubectl", "postgresql": "psql", "sqlite": "sqlite3", "openssh": "ssh",
	"libressl": "openssl", "gnupg": "gpg", "bind": "dig", "graphviz": "dot", "ghostscript": "gs",
	"poppler": "pdftotext", "protobuf": "protoc", "sevenzip": "7zz", "p7zip": "7z", "aria2": "aria2c",
	"netcat": "nc", "wireguard-tools": "wg", "moreutils": "sponge", "universal-ctags": "ctags",
	"erlang": "erl", "llvm": "clang", "redis": "redis-cli", "mongodb-community": "mongod",
	"mosh": "mosh-client", "qemu": "qemu-system-x86_64", "inetutils": "ftp",
}

// CommandChoices is what Try it knows about a formula's programs.
type CommandChoices struct {
	// Commands are the programs the formula provides, when it is installed
	// and they could be read. Empty otherwise.
	Commands []string `json:"commands"`
	// Default is the one to fill in.
	Default string `json:"default"`
	// Guessed says Default is a guess from the name, because the formula's
	// programs aren't known. Run can fail with "command not found".
	Guessed bool `json:"guessed"`
}

// Choose picks the default program from a formula's executables: the only
// one, else the one named like the formula (or the known name), else the first.
func Choose(formula string, executables []string) CommandChoices {
	sort.Strings(executables)
	guess := DefaultCommand(formula)
	c := CommandChoices{Commands: executables, Default: guess, Guessed: true}
	if len(executables) == 0 {
		return c
	}
	c.Guessed = false
	has := func(n string) bool {
		for _, e := range executables {
			if e == n {
				return true
			}
		}
		return false
	}
	switch {
	case len(executables) == 1:
		c.Default = executables[0]
	case has(guess):
	default:
		c.Default = executables[0]
	}
	return c
}

// bare is the formula name without a tap.
func bare(formula string) string {
	return formula[strings.LastIndex(formula, "/")+1:]
}

// Commands finds the programs a formula provides. For one that is installed it
// reads its bin folder, which brew --prefix names. For one that isn't it
// answers from the known list, or the name itself, marked as a guess. It
// only reads.
func (r *Runner) Commands(ctx context.Context, formula string) CommandChoices {
	brewPath, err := r.BrewPath()
	if err == nil && r.isInstalled(ctx, brewPath, formula) {
		if prefix := r.prefix(ctx, brewPath, formula); prefix != "" {
			if names := executablesIn(filepath.Join(prefix, "bin")); len(names) > 0 {
				return Choose(formula, names)
			}
		}
	}
	return CommandChoices{Default: DefaultCommand(formula), Guessed: !isKnown(formula)}
}

// isKnown says whether the default is known to be right: the formula has an
// entry in the known list, or its name is its program (a guess that is
// usually right but not checked, so it is not "known").
func isKnown(formula string) bool {
	name := bare(formula)
	if i := strings.Index(name, "@"); i > 0 {
		name = name[:i]
	}
	_, ok := knownCommands[name]
	return ok
}

func (r *Runner) prefix(ctx context.Context, brewPath, formula string) string {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, brewPath, "--prefix", formula)
	cmd.Env = r.Env()
	out, err := cmd.Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}

// executablesIn lists the files in dir that can run and have a name the
// Command field accepts.
func executablesIn(dir string) []string {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var names []string
	for _, e := range entries {
		info, err := os.Stat(filepath.Join(dir, e.Name()))
		if err != nil || info.IsDir() || info.Mode()&0o111 == 0 || !commandPattern.MatchString(e.Name()) {
			continue
		}
		names = append(names, e.Name())
	}
	return names
}
