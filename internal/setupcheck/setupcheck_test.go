package setupcheck

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"mead/internal/brew"
)

// fixture is a fake Mac in a temporary folder: a home, a Homebrew prefix with
// a few kegs linked into bin, and the PATH of a shell.
type fixture struct {
	t      *testing.T
	root   string
	home   string
	prefix string
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	root := t.TempDir()
	f := &fixture{t: t, root: root, home: filepath.Join(root, "home"), prefix: filepath.Join(root, "homebrew")}
	for _, d := range []string{f.home, f.prefix + "/bin", f.prefix + "/Cellar", f.prefix + "/Caskroom", f.prefix + "/etc"} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	f.write(f.prefix+"/bin/brew", "#!/bin/sh\n", 0o755)
	return f
}

func (f *fixture) write(path, text string, mode os.FileMode) {
	f.t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		f.t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), mode); err != nil {
		f.t.Fatal(err)
	}
}

// keg installs a formula with one program and links it into bin.
func (f *fixture) keg(formula, program string) {
	f.t.Helper()
	real := filepath.Join(f.prefix, "Cellar", formula, "1.0", "bin", program)
	f.write(real, "#!/bin/sh\n", 0o755)
	if err := os.Symlink(filepath.Join("..", "Cellar", formula, "1.0", "bin", program), filepath.Join(f.prefix, "bin", program)); err != nil {
		f.t.Fatal(err)
	}
}

func (f *fixture) brew() string { return f.prefix + "/bin/brew" }

// inputs is a user who is an admin, owns everything and has Homebrew set up.
func (f *fixture) inputs() Inputs {
	return Inputs{
		GOOS: "darwin", Arch: "arm64", Home: f.home, User: "sam", Shell: "/bin/zsh",
		Path: f.prefix + "/bin:/usr/bin:/bin", BrewPath: f.brew(),
		Candidates: []string{f.home + "/homebrew/bin/brew", f.home + "/.homebrew/bin/brew"},
		Groups:     []string{"staff", "admin"}, UID: os.Getuid(), GIDs: []int{os.Getgid()},
	}
}

func get(t *testing.T, r Report, id string) Check {
	t.Helper()
	for _, c := range r.Checks {
		if c.ID == id {
			return c
		}
	}
	t.Fatalf("no %s check in %v", id, r.Checks)
	return Check{}
}

func kinds(c Check) []string {
	out := []string{}
	for _, cmd := range c.Commands {
		out = append(out, cmd.Kind)
	}
	return out
}

func TestRunEverythingFine(t *testing.T) {
	f := newFixture(t)
	f.write(f.home+"/.zprofile", "eval \"$("+f.brew()+" shellenv)\"\n", 0o644)
	r := Run(f.inputs())
	// The temporary prefix isn't the standard one.
	if r.Prefix != f.prefix || r.Brew != f.brew() || r.User != "sam" {
		t.Errorf("report = %+v", r)
	}
	var ids []string
	for _, c := range r.Checks {
		ids = append(ids, c.ID)
		if c.Status != StatusOK && c.ID != CheckPrefix {
			t.Errorf("%s = %s (%s)", c.ID, c.Status, c.Reason)
		}
	}
	if strings.Join(ids, " ") != "brew admin ownership prefix brews shell shadow casks" {
		t.Errorf("checks = %v", ids)
	}
	if r.Attention != 1 || get(t, r, CheckPrefix).Status != StatusWarning {
		t.Errorf("only the non-standard prefix needs attention: %d", r.Attention)
	}
}

func TestRunWithoutHomebrewSkipsWhatNeedsIt(t *testing.T) {
	f := newFixture(t)
	in := f.inputs()
	in.BrewPath = ""
	r := Run(in)
	if c := get(t, r, CheckBrew); c.Status != StatusProblem || c.Reason != "" || !slices.Equal(kinds(c), []string{"install"}) {
		t.Errorf("brew = %+v", c)
	}
	for _, id := range []string{CheckOwnership, CheckPrefix, CheckShell, CheckShadow} {
		if get(t, r, id).Status != StatusSkipped {
			t.Errorf("%s = %s, want skipped", id, get(t, r, id).Status)
		}
	}
	if r.Brew != "" || r.Prefix != "" {
		t.Errorf("report = %+v", r)
	}
}

func TestMissingHomebrewForANonAdminOffersAFolderInTheHome(t *testing.T) {
	f := newFixture(t)
	in := f.inputs()
	in.BrewPath, in.Groups = "", []string{"staff"}
	c := get(t, Run(in), CheckBrew)
	if c.Reason != "noAdmin" || !slices.Equal(kinds(c), []string{"untar"}) || !strings.Contains(c.Commands[0].Text, `"$HOME/homebrew"`) {
		t.Errorf("brew = %+v", c)
	}
}

func TestAdminGroup(t *testing.T) {
	f := newFixture(t)
	for _, tc := range []struct {
		name       string
		goos       string
		groups     []string
		appDir     string
		wantStatus string
		wantReason string
	}{
		{"admin", "darwin", []string{"staff", "admin"}, "", StatusOK, ""},
		{"standard user", "darwin", []string{"staff", "everyone"}, "", StatusWarning, "noAppDir"},
		{"standard user with an app folder", "darwin", []string{"staff"}, "/Users/sam/Applications", StatusWarning, ""},
		{"linux has no admin group", "linux", nil, "", StatusOK, ""},
		{"groups unknown", "darwin", nil, "", StatusWarning, "noAppDir"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			in := f.inputs()
			in.GOOS, in.Groups, in.CaskAppDir = tc.goos, tc.groups, tc.appDir
			c := get(t, Run(in), CheckAdmin)
			if c.Status != tc.wantStatus || c.Reason != tc.wantReason {
				t.Errorf("admin = %s/%s, want %s/%s", c.Status, c.Reason, tc.wantStatus, tc.wantReason)
			}
			if tc.wantReason == "noAppDir" && !slices.Equal(kinds(c), []string{"appdir"}) {
				t.Errorf("commands = %v", c.Commands)
			}
		})
	}
}

func TestOwnership(t *testing.T) {
	f := newFixture(t)
	if err := os.Chmod(f.prefix+"/Cellar", 0o755); err != nil {
		t.Fatal(err)
	}
	in := f.inputs()
	if c := get(t, Run(in), CheckOwnership); c.Status != StatusOK {
		t.Fatalf("an owner can write: %+v", c)
	}

	// Someone else's: another uid, no shared group, nothing open to everyone.
	in.UID, in.GIDs = os.Getuid()+1000, []int{os.Getgid() + 1000}
	c := get(t, Run(in), CheckOwnership)
	if c.Status != StatusProblem || !slices.Contains(c.Items, f.prefix) || !slices.Contains(c.Items, f.prefix+"/Cellar") {
		t.Fatalf("ownership = %+v", c)
	}
	if slices.Contains(c.Items, f.prefix+"/lib") {
		t.Errorf("a folder that isn't there was listed: %v", c.Items)
	}
	if len(c.Commands) != 1 || c.Commands[0].Kind != "chown" || c.Commands[0].Text != "sudo chown -R sam "+f.prefix {
		t.Errorf("commands = %v", c.Commands)
	}

	// A group the user is in, with group write, is fine.
	if err := os.Chmod(f.prefix+"/Cellar", 0o775); err != nil {
		t.Fatal(err)
	}
	in.GIDs = []int{os.Getgid()}
	in.UID = os.Getuid() + 1000
	if c := get(t, Run(in), CheckOwnership); slices.Contains(c.Items, f.prefix+"/Cellar") {
		t.Errorf("group write ignored: %v", c.Items)
	}

	// A folder open to everyone is fine too.
	if err := os.Chmod(f.prefix+"/Caskroom", 0o777); err != nil {
		t.Fatal(err)
	}
	in.GIDs = nil
	if c := get(t, Run(in), CheckOwnership); slices.Contains(c.Items, f.prefix+"/Caskroom") {
		t.Errorf("world write ignored: %v", c.Items)
	}

	// Root can write anywhere.
	in.UID = 0
	if c := get(t, Run(in), CheckOwnership); c.Status != StatusOK {
		t.Errorf("root = %+v", c)
	}
}

func TestOwnershipForANonAdminIsForAnAdministratorToRun(t *testing.T) {
	f := newFixture(t)
	in := f.inputs()
	in.UID, in.GIDs, in.Groups = os.Getuid()+1000, nil, []string{"staff"}
	c := get(t, Run(in), CheckOwnership)
	// It can't run sudo itself, so the command is for an administrator to run.
	if c.Status != StatusProblem || c.Reason != "noAdmin" || !slices.Equal(kinds(c), []string{"chown"}) {
		t.Errorf("ownership = %+v", c)
	}
}

func TestOwnershipLeavesUsrLocalItself(t *testing.T) {
	// Only the folders inside are Homebrew's on an Intel Mac. This doesn't
	// have /usr/local/bin/brew on the machine running the test, so it checks
	// the rule through the folder list.
	f := newFixture(t)
	in := f.inputs()
	in.UID, in.GIDs = os.Getuid()+1000, nil
	c := checkOwnership(in, "/usr/local")
	if slices.Contains(c.Items, "/usr/local") {
		t.Errorf("/usr/local itself was listed: %v", c.Items)
	}
}

func TestPrefix(t *testing.T) {
	f := newFixture(t)
	for _, tc := range []struct {
		name         string
		goos, arch   string
		brew         string
		status, why  string
		wantStandard string
	}{
		{"apple standard", "darwin", "arm64", "/opt/homebrew/bin/brew", StatusOK, "", "/opt/homebrew"},
		{"intel standard", "darwin", "x86_64", "/usr/local/bin/brew", StatusOK, "", "/usr/local"},
		{"linux standard", "linux", "x86_64", "/home/linuxbrew/.linuxbrew/bin/brew", StatusOK, "", "/home/linuxbrew/.linuxbrew"},
		{"custom", "darwin", "arm64", f.brew(), StatusWarning, "", "/opt/homebrew"},
		{"intel homebrew on apple silicon", "darwin", "arm64", "/usr/local/bin/brew", StatusWarning, "intelOnApple", "/opt/homebrew"},
		{"apple prefix on an intel mac", "darwin", "x86_64", "/opt/homebrew/bin/brew", StatusWarning, "", "/usr/local"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			in := f.inputs()
			in.GOOS, in.Arch, in.BrewPath = tc.goos, tc.arch, tc.brew
			c := checkPrefix(in, prefixOf(tc.brew))
			if c.Status != tc.status || c.Reason != tc.why {
				t.Errorf("prefix = %s/%s", c.Status, c.Reason)
			}
			if tc.status == StatusWarning && (len(c.Items) != 2 || c.Items[1] != tc.wantStandard) {
				t.Errorf("items = %v", c.Items)
			}
		})
	}
}

func TestMoreThanOneHomebrew(t *testing.T) {
	f := newFixture(t)
	other := filepath.Join(f.root, "other")
	f.write(other+"/bin/brew", "#!/bin/sh\n", 0o755)
	in := f.inputs()

	// One brew on the PATH is just one.
	if c := get(t, Run(in), CheckBrews); c.Status != StatusOK {
		t.Fatalf("brews = %+v", c)
	}

	// Another one, and the shell reaches it first.
	in.Path = other + "/bin:" + f.prefix + "/bin"
	c := get(t, Run(in), CheckBrews)
	if c.Status != StatusWarning || c.Reason != "differs" || len(c.Items) != 2 || !slices.Equal(kinds(c), []string{"whichBrew"}) {
		t.Fatalf("brews = %+v", c)
	}

	// The shell reaches the one mead uses first.
	in.Path = f.prefix + "/bin:" + other + "/bin"
	if c := get(t, Run(in), CheckBrews); c.Status != StatusWarning || c.Reason != "" {
		t.Errorf("brews = %+v", c)
	}
}

func TestMoreThanOneHomebrewFindsTheUsualPlaces(t *testing.T) {
	f := newFixture(t)
	f.write(f.home+"/homebrew/bin/brew", "#!/bin/sh\n", 0o755)
	f.write(f.home+"/.homebrew/bin/brew", "#!/bin/sh\n", 0o755)
	in := f.inputs()
	in.Path = ""
	c := get(t, Run(in), CheckBrews)
	if c.Status != StatusWarning || !slices.Contains(c.Items, f.home+"/homebrew/bin/brew") || !slices.Contains(c.Items, f.home+"/.homebrew/bin/brew") {
		t.Errorf("brews = %+v", c)
	}
	// The same prefix twice is one Homebrew.
	if got := findBrews(in, []string{f.home + "/homebrew/bin", f.home + "/homebrew/bin"}); len(got) != 2 {
		t.Errorf("findBrews = %v", got)
	}
}

func TestShell(t *testing.T) {
	f := newFixture(t)
	line := `eval "$(` + f.brew() + ` shellenv)"`
	for _, tc := range []struct {
		name    string
		shell   string
		files   map[string]string
		ok      bool
		file    string
		wantCmd string
	}{
		{"zsh with shellenv in .zprofile", "/bin/zsh", map[string]string{".zprofile": line + "\n"}, true, ".zprofile", ""},
		{"zsh with the bare command", "/bin/zsh", map[string]string{".zshrc": `eval "$(brew shellenv)"`}, true, ".zshrc", ""},
		{"zsh with an exported PATH", "/bin/zsh", map[string]string{".zshenv": `export PATH="` + f.prefix + `/bin:$PATH"`}, true, ".zshenv", ""},
		{"zsh with the line commented out", "/bin/zsh", map[string]string{".zprofile": "# " + line + "\n"}, false, "~/.zprofile", line},
		{"zsh with nothing", "/bin/zsh", map[string]string{}, false, "~/.zprofile", line},
		{"zsh with the line in a bash file", "/bin/zsh", map[string]string{".bash_profile": line}, false, "~/.zprofile", line},
		{"bash with shellenv", "/bin/bash", map[string]string{".bash_profile": line}, true, ".bash_profile", ""},
		{"bash with nothing", "/bin/bash", map[string]string{".zprofile": line}, false, "~/.bash_profile", line},
		{"fish", "/opt/homebrew/bin/fish", map[string]string{".config/fish/config.fish": f.brew() + " shellenv | source"}, true, "config.fish", ""},
		{"fish with nothing", "/opt/homebrew/bin/fish", map[string]string{}, false, "~/.config/fish/config.fish", f.brew() + " shellenv | source"},
		{"fish conf.d", "/opt/homebrew/bin/fish", map[string]string{".config/fish/conf.d/brew.fish": f.brew() + " shellenv | source"}, true, "brew.fish", ""},
		{"another shell reads both", "/bin/tcsh", map[string]string{".bash_profile": line}, true, ".bash_profile", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			home := t.TempDir()
			for name, text := range tc.files {
				f.write(filepath.Join(home, name), text, 0o644)
			}
			in := f.inputs()
			in.Home, in.Shell = home, tc.shell
			c := checkShell(in, f.prefix, readProfile(in))
			if tc.ok {
				if c.Status != StatusOK || len(c.Items) != 1 || !strings.HasSuffix(c.Items[0], tc.file) {
					t.Errorf("shell = %+v", c)
				}
				return
			}
			if c.Status != StatusWarning || c.Items[0] != tc.file {
				t.Fatalf("shell = %+v", c)
			}
			if c.Commands[0].Kind != "shellLine" || c.Commands[0].Text != tc.wantCmd {
				t.Errorf("line = %q, want %q", c.Commands[0].Text, tc.wantCmd)
			}
			app := c.Commands[1]
			if app.Kind != "shellAppend" || !strings.HasPrefix(app.Text, "echo '"+tc.wantCmd+"' >> "+tc.file) && !strings.Contains(app.Text, ">> "+tc.file) {
				t.Errorf("append = %q", app.Text)
			}
			// It tells the user what to run. It never writes the file.
			if _, err := os.Stat(filepath.Join(home, strings.TrimPrefix(tc.file, "~/"))); err == nil && len(tc.files) == 0 {
				t.Errorf("%s was created", tc.file)
			}
		})
	}
}

func TestShellFishAppendMakesTheFolder(t *testing.T) {
	f := newFixture(t)
	in := f.inputs()
	in.Shell = "/usr/local/bin/fish"
	c := checkShell(in, f.prefix, readProfile(in))
	if !strings.HasPrefix(c.Commands[1].Text, "mkdir -p ~/.config/fish && echo ") {
		t.Errorf("append = %q", c.Commands[1].Text)
	}
}

func TestShellProfileCheckNeverWrites(t *testing.T) {
	f := newFixture(t)
	f.write(f.home+"/.zprofile", "export A=1\n", 0o644)
	before, _ := os.ReadFile(f.home + "/.zprofile")
	Run(f.inputs())
	after, _ := os.ReadFile(f.home + "/.zprofile")
	entries, _ := os.ReadDir(f.home)
	if string(before) != string(after) || len(entries) != 1 {
		t.Errorf("the profile changed: %q, %d files", after, len(entries))
	}
}

func TestShellUnreadableProfile(t *testing.T) {
	if os.Getuid() == 0 {
		t.Skip("root reads everything")
	}
	f := newFixture(t)
	f.write(f.home+"/.zprofile", "x", 0o000)
	c := checkShell(f.inputs(), f.prefix, readProfile(f.inputs()))
	if c.Status != StatusWarning || c.Reason != "unreadable" || !slices.Contains(c.Items, f.home+"/.zprofile") {
		t.Errorf("shell = %+v", c)
	}
}

func TestShellWithNoHome(t *testing.T) {
	f := newFixture(t)
	in := f.inputs()
	in.Home = ""
	if p := readProfile(in); len(p.Order) != 0 {
		t.Errorf("profile = %+v", p)
	}
}

func TestShadow(t *testing.T) {
	f := newFixture(t)
	f.keg("python@3.13", "python3")
	f.keg("node", "node")
	f.keg("wget", "wget")
	shims := filepath.Join(f.home, ".pyenv/shims")
	f.write(shims+"/python3", "#!/bin/sh\n", 0o755)
	f.write(shims+"/pip", "#!/bin/sh\n", 0o755)
	f.write(shims+"/notexec", "x", 0o644)
	nvm := filepath.Join(f.home, ".nvm/versions/node/v22.1.0/bin")
	f.write(nvm+"/node", "#!/bin/sh\n", 0o755)
	f.write(f.root+"/usr/bin/wget", "#!/bin/sh\n", 0o755)

	in := f.inputs()
	in.Path = strings.Join([]string{shims, nvm, f.root + "/usr/bin", f.prefix + "/bin", "/usr/bin"}, ":")
	r := Run(in)
	c := get(t, r, CheckShadow)
	if c.Status != StatusWarning {
		t.Fatalf("shadow = %+v", c)
	}
	if len(c.Shadows) != 3 {
		t.Fatalf("shadows = %+v", c.Shadows)
	}
	by := map[string]Shadow{}
	for _, s := range c.Shadows {
		by[s.Source] = s
	}
	if s := by["pyenv"]; !slices.Equal(s.Names, []string{"python3"}) || !slices.Equal(s.Formulae, []string{"python@3.13"}) || s.Total != 1 || s.Dir != shims {
		t.Errorf("pyenv = %+v", s)
	}
	if s := by["nvm"]; !slices.Equal(s.Names, []string{"node"}) || !slices.Equal(s.Formulae, []string{"node"}) {
		t.Errorf("nvm = %+v", s)
	}
	if s := by["other"]; !slices.Equal(s.Names, []string{"wget"}) {
		t.Errorf("other = %+v", s)
	}
	if !slices.Equal(kinds(c), []string{"whichAll"}) || c.Commands[0].Text != "which -a python3" {
		t.Errorf("commands = %v", c.Commands)
	}
	if r.Attention != 3 { // the temporary prefix, no profile line and the shadowing
		t.Errorf("attention = %d", r.Attention)
	}
}

func TestShadowIgnoresWhatHomebrewOwnsAndWhatIsAfterIt(t *testing.T) {
	f := newFixture(t)
	f.keg("wget", "wget")
	// After Homebrew's bin, so Homebrew's wins.
	f.write(f.root+"/after/wget", "#!/bin/sh\n", 0o755)
	// Before it, but a link to the same program.
	if err := os.MkdirAll(f.root+"/links", 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(f.prefix+"/bin/wget", f.root+"/links/wget"); err != nil {
		t.Fatal(err)
	}
	// A folder that isn't there.
	in := f.inputs()
	in.Path = strings.Join([]string{f.root + "/missing", f.root + "/links", f.prefix + "/bin", f.root + "/after"}, ":")
	if c := get(t, Run(in), CheckShadow); c.Status != StatusOK || len(c.Shadows) != 0 {
		t.Errorf("shadow = %+v", c)
	}
}

func TestShadowSkippedWhenHomebrewIsNotOnThePath(t *testing.T) {
	f := newFixture(t)
	in := f.inputs()
	in.Path = "/usr/bin:/bin"
	if c := get(t, Run(in), CheckShadow); c.Status != StatusSkipped || c.Reason != "notOnPath" {
		t.Errorf("shadow = %+v", c)
	}
}

func TestShadowNamesTheSystemAndAnotherHomebrew(t *testing.T) {
	f := newFixture(t)
	f.keg("git", "git")
	other := filepath.Join(f.root, "elsewhere")
	f.write(other+"/bin/brew", "#!/bin/sh\n", 0o755)
	f.write(other+"/bin/git", "#!/bin/sh\n", 0o755)
	in := f.inputs()
	in.Path = other + "/bin:" + f.prefix + "/bin"
	c := get(t, Run(in), CheckShadow)
	if len(c.Shadows) != 1 || c.Shadows[0].Source != "otherBrew" {
		t.Errorf("shadows = %+v", c.Shadows)
	}
}

func TestShadowListsAtMostSoMany(t *testing.T) {
	f := newFixture(t)
	shims := filepath.Join(f.home, ".asdf/shims")
	for i := 0; i < maxShadowNames+5; i++ {
		name := "tool" + string(rune('a'+i%26)) + string(rune('a'+i/26))
		f.keg(name, name)
		f.write(shims+"/"+name, "#!/bin/sh\n", 0o755)
	}
	in := f.inputs()
	in.Path = shims + ":" + f.prefix + "/bin"
	c := get(t, Run(in), CheckShadow)
	s := c.Shadows[0]
	if s.Source != "asdf" || len(s.Names) != maxShadowNames || s.Total != maxShadowNames+5 || len(s.Formulae) != maxShadowNames {
		t.Errorf("shadow = %d names, total %d, %s", len(s.Names), s.Total, s.Source)
	}
	if !slices.IsSorted(s.Names) {
		t.Errorf("names not sorted: %v", s.Names)
	}
}

func TestShadowByAFolderTheProfileAdds(t *testing.T) {
	f := newFixture(t)
	f.keg("python@3.13", "python3")
	shims := filepath.Join(f.home, ".pyenv/shims")
	f.write(shims+"/python3", "#!/bin/sh\n", 0o755)
	f.write(f.home+"/.zshrc", "# eval \"$(pyenv init -)\"\n", 0o644) // commented out: not set up
	in := f.inputs()
	in.Path = f.prefix + "/bin:/usr/bin"
	if c := get(t, Run(in), CheckShadow); c.Status != StatusOK {
		t.Fatalf("a comment set pyenv up: %+v", c)
	}
	f.write(f.home+"/.zshrc", "eval \"$(pyenv init -)\"\n", 0o644)
	c := get(t, Run(in), CheckShadow)
	if c.Status != StatusWarning || len(c.Shadows) != 1 || !c.Shadows[0].FromProfile || c.Shadows[0].Source != "pyenv" {
		t.Errorf("shadow = %+v", c)
	}
	// Already on the PATH, so it isn't added twice.
	in.Path = shims + ":" + f.prefix + "/bin"
	if c := get(t, Run(in), CheckShadow); len(c.Shadows) != 1 || c.Shadows[0].FromProfile {
		t.Errorf("shadow = %+v", c)
	}
}

func TestProfileDirsPicksTheNewestNodeAndSkipsMissingOnes(t *testing.T) {
	f := newFixture(t)
	f.write(f.home+"/.nvm/versions/node/v20.1.0/bin/node", "x", 0o755)
	f.write(f.home+"/.nvm/versions/node/v22.1.0/bin/node", "x", 0o755)
	f.write(f.home+"/.bash_profile", "export NVM_DIR=\"$HOME/.nvm\"\nsource ~/.cargo/env\nexport PATH=$HOME/.rbenv/shims:$PATH\n", 0o644)
	in := f.inputs()
	in.Shell = "/bin/bash"
	got := profileDirs(in, readProfile(in))
	if len(got) != 1 || got[0] != f.home+"/.nvm/versions/node/v22.1.0/bin" {
		t.Errorf("profileDirs = %v", got)
	}
}

func TestSourceOf(t *testing.T) {
	f := newFixture(t)
	for dir, want := range map[string]string{
		"/Users/a/.pyenv/shims":                        "pyenv",
		"/Users/a/.asdf/shims":                         "asdf",
		"/Users/a/.nvm/versions/node/v1/bin":           "nvm",
		"/Users/a/.rbenv/shims":                        "rbenv",
		"/Users/a/.nodenv/shims":                       "nodenv",
		"/Users/a/.cargo/bin":                          "cargo",
		"/Users/a/.sdkman/candidates/java/current/bin": "sdkman",
		"/Users/a/miniconda3/bin":                      "conda",
		"/opt/anaconda3/bin":                           "conda",
		"/opt/local/bin":                               "macports",
		"/opt/local/sbin":                              "macports",
		"/usr/bin":                                     "system",
		"/bin":                                         "system",
		"/sbin":                                        "system",
		"/somewhere/else":                              "other",
	} {
		if got := sourceOf(dir, f.prefix); got != want {
			t.Errorf("sourceOf(%s) = %s, want %s", dir, got, want)
		}
	}
}

func TestCasks(t *testing.T) {
	f := newFixture(t)
	in := f.inputs()
	in.Casks = []Cask{{Name: "firefox"}, {Name: "zoom", Pkg: true}, {Name: "microsoft-teams", Pkg: true}}
	c := get(t, Run(in), CheckCasks)
	if c.Status != StatusInfo || !slices.Equal(c.Items, []string{"microsoft-teams", "zoom"}) || c.Commands[0].Text != "brew upgrade --cask microsoft-teams zoom" {
		t.Errorf("casks = %+v", c)
	}
	in.Groups = []string{"staff"}
	if c := get(t, Run(in), CheckCasks); c.Status != StatusWarning || c.Reason != "noAdmin" {
		t.Errorf("casks = %+v", c)
	}
	in.Casks = []Cask{{Name: "firefox"}}
	if c := get(t, Run(in), CheckCasks); c.Status != StatusOK || len(c.Items) != 0 {
		t.Errorf("casks = %+v", c)
	}
}

func TestStandardPrefix(t *testing.T) {
	for _, tc := range []struct{ goos, arch, want string }{
		{"darwin", "arm64", "/opt/homebrew"}, {"darwin", "x86_64", "/usr/local"}, {"linux", "arm64", "/home/linuxbrew/.linuxbrew"},
	} {
		if got := StandardPrefix(tc.goos, tc.arch); got != tc.want {
			t.Errorf("StandardPrefix(%s, %s) = %s", tc.goos, tc.arch, got)
		}
	}
}

func TestSplitPath(t *testing.T) {
	got := splitPath(" /a/b/ ::/c//d:")
	if !slices.Equal(got, []string{"/a/b", "/c/d"}) {
		t.Errorf("splitPath = %v", got)
	}
}

func TestShellQuote(t *testing.T) {
	for in, want := range map[string]string{"/opt/homebrew": "/opt/homebrew", "/Users/a b/hb": "'/Users/a b/hb'", "/x'y": `'/x'\''y'`} {
		if got := shellQuote(in); got != want {
			t.Errorf("shellQuote(%q) = %s, want %s", in, got, want)
		}
	}
}

// writeShell makes a stand-in for a login shell that prints a PATH.
func writeShell(t *testing.T, body string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "zsh")
	if err := os.WriteFile(p, []byte("#!/bin/sh\n"+body+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestLoginPath(t *testing.T) {
	ctx := context.Background()
	if got := LoginPath(ctx, writeShell(t, `printf '/a:/b'`), "/fallback"); got != "/a:/b" {
		t.Errorf("LoginPath = %q", got)
	}
	// A profile that prints a greeting.
	if got := LoginPath(ctx, writeShell(t, `echo hello; printf '/a:/b'`), "/fallback"); got != "/a:/b" {
		t.Errorf("LoginPath with a greeting = %q", got)
	}
	// Told to be a login shell that runs one command.
	args := writeShell(t, `printf '%s' "$1 $2"`)
	if got := LoginPath(ctx, args, "/fallback"); got != "-l -c" {
		t.Errorf("shell arguments = %q", got)
	}
	for name, shell := range map[string]string{
		"fails":  writeShell(t, `exit 1`),
		"silent": writeShell(t, `true`),
		"absent": "/no/such/shell",
		"none":   "",
	} {
		if got := LoginPath(ctx, shell, "/fallback"); got != "/fallback" {
			t.Errorf("%s: LoginPath = %q", name, got)
		}
	}
}

// A profile that starts a background process which keeps stdout open must not
// hold LoginPath past its timeout (issue 481).
func TestLoginPathGivesUpOnTime(t *testing.T) {
	shell := writeShell(t, `(sleep 8 >/dev/null 2>&1 &); sleep 8`)
	start := time.Now()
	got := LoginPath(context.Background(), shell, "/fallback")
	if got != "/fallback" {
		t.Errorf("LoginPath = %q", got)
	}
	if took := time.Since(start); took > shellTimeout+2*time.Second {
		t.Errorf("LoginPath took %v, want about %v", took, shellTimeout)
	}
	// With the PATH printed first, the answer still comes back on time.
	shell = writeShell(t, `printf '/a:/b'; sleep 8 </dev/null &
sleep 8`)
	start = time.Now()
	if got := LoginPath(context.Background(), shell, "/fallback"); got != "/fallback" && got != "/a:/b" {
		t.Errorf("LoginPath = %q", got)
	}
	if took := time.Since(start); took > shellTimeout+2*time.Second {
		t.Errorf("second LoginPath took %v", took)
	}
}

func TestLoginPathForFish(t *testing.T) {
	var got []string
	old := runCommand
	defer func() { runCommand = old }()
	runCommand = func(_ context.Context, _ []string, name string, args ...string) (string, error) {
		got = append([]string{name}, args...)
		return "/f:/g\n", nil
	}
	if p := LoginPath(context.Background(), "/opt/homebrew/bin/fish", ""); p != "/f:/g" {
		t.Errorf("LoginPath = %q", p)
	}
	if got[len(got)-1] != "string join : $PATH" {
		t.Errorf("fish was asked %v", got)
	}
}

func TestGroupNames(t *testing.T) {
	old := runCommand
	defer func() { runCommand = old }()
	runCommand = func(_ context.Context, _ []string, name string, args ...string) (string, error) {
		if name != "id" || !slices.Equal(args, []string{"-Gn"}) {
			t.Errorf("ran %s %v", name, args)
		}
		return "staff admin _developer\n", nil
	}
	if got := groupNames(context.Background()); !slices.Equal(got, []string{"staff", "admin", "_developer"}) {
		t.Errorf("groups = %v", got)
	}
	runCommand = func(context.Context, []string, string, ...string) (string, error) { return "", errors.New("no id") }
	if got := groupNames(context.Background()); got != nil {
		t.Errorf("groups = %v", got)
	}
}

func TestRealReadsThisMac(t *testing.T) {
	f := newFixture(t)
	old := runCommand
	defer func() { runCommand = old }()
	runCommand = func(_ context.Context, _ []string, name string, args ...string) (string, error) {
		if name == "id" {
			return "staff", nil
		}
		return f.prefix + "/bin:/usr/bin", nil
	}
	t.Setenv("SHELL", "/bin/zsh")
	t.Setenv("HOME", f.home)
	// Not this machine's Homebrew: a fake Mac with only the fixture's brew.
	r := Real(context.Background(), Options{BrewPath: f.brew(), CaskAppDir: "/x", GOOS: "darwin", Arch: "arm64", Candidates: []string{}})
	if r.Brew != f.brew() || r.Prefix != f.prefix || r.User == "" || len(r.Checks) != 8 {
		t.Errorf("report = %+v", r)
	}
	if get(t, r, CheckAdmin).Status != StatusWarning || get(t, r, CheckShell).Status != StatusWarning {
		t.Errorf("checks = %+v", r.Checks)
	}
}

func TestLoadAsksForCasksOnlyWhenHomebrewIsThere(t *testing.T) {
	var got Options
	run := func(_ context.Context, o Options) Report { got = o; return Report{} }
	pkgs := []brew.BrewPackage{
		{Name: "wget"},
		{Name: "zoom", IsCask: true, Artifacts: []string{"App: zoom.us.app", "Installer package: zoomusInstaller.pkg"}},
		{Name: "firefox", IsCask: true, Artifacts: []string{"App: Firefox.app"}},
	}
	listed := 0
	installed := func(context.Context) ([]brew.BrewPackage, error) { listed++; return pkgs, nil }

	Load(context.Background(), Source{
		BrewPath: func() (string, error) { return "/opt/homebrew/bin/brew", nil }, Installed: installed, CaskAppDir: "/Apps", Run: run,
	})
	if got.BrewPath != "/opt/homebrew/bin/brew" || got.CaskAppDir != "/Apps" || listed != 1 {
		t.Fatalf("options = %+v, listed %d", got, listed)
	}
	if !slices.Equal(got.Casks, []Cask{{Name: "zoom", Pkg: true}, {Name: "firefox"}}) {
		t.Errorf("casks = %v", got.Casks)
	}

	// No Homebrew: it isn't asked about packages.
	Load(context.Background(), Source{BrewPath: func() (string, error) { return "", errors.New("no brew") }, Installed: installed, Run: run})
	if got.BrewPath != "" || got.Casks != nil || listed != 1 {
		t.Errorf("options = %+v, listed %d", got, listed)
	}

	// brew can't list them: the check goes on without casks.
	Load(context.Background(), Source{
		BrewPath:  func() (string, error) { return "/x/bin/brew", nil },
		Installed: func(context.Context) ([]brew.BrewPackage, error) { return nil, errors.New("busy") }, Run: run,
	})
	if got.BrewPath != "/x/bin/brew" || got.Casks != nil {
		t.Errorf("options = %+v", got)
	}
}

func TestLoadLooksForBrewEveryTime(t *testing.T) {
	asked := 0
	s := Source{
		BrewPath: func() (string, error) { asked++; return "", errors.New("no brew") },
		Run:      func(context.Context, Options) Report { return Report{} },
	}
	Load(context.Background(), s)
	Load(context.Background(), s)
	if asked != 2 {
		t.Errorf("asked %d times", asked)
	}
}

func TestLoadDefaultsAreReadOnly(t *testing.T) {
	// The real checks on a fake home with no shell: finds out and doesn't fail.
	t.Setenv("HOME", t.TempDir())
	t.Setenv("SHELL", "")
	t.Setenv("PATH", "/usr/bin:/bin")
	r := Load(context.Background(), Source{
		BrewPath: func() (string, error) { return "", errors.New("none") },
	})
	if len(r.Checks) != 8 || get(t, r, CheckBrew).Status != StatusProblem {
		t.Errorf("report = %+v", r)
	}
}

func TestLinuxDefaults(t *testing.T) {
	f := newFixture(t)
	in := f.inputs()
	in.GOOS, in.Arch = "linux", "x86_64"
	// Linux has no admin group to be in.
	in.Groups = nil
	if c := get(t, Run(in), CheckAdmin); c.Status != StatusOK {
		t.Errorf("admin = %+v", c)
	}
	// Linuxbrew's own prefix is the standard one, and /opt/homebrew isn't.
	for brew, want := range map[string]string{
		"/home/linuxbrew/.linuxbrew/bin/brew": StatusOK,
		"/opt/homebrew/bin/brew":              StatusWarning,
	} {
		if c := checkPrefix(in, prefixOf(brew)); c.Status != want || c.Reason != "" {
			t.Errorf("%s: prefix = %+v", brew, c)
		}
	}
	// Bash on Linux reads ~/.bashrc, and ~/.profile counts as setting it up.
	in.Shell = "/bin/bash"
	c := checkShell(in, f.prefix, readProfile(in))
	if c.Status != StatusWarning || c.Items[0] != "~/.bashrc" || !strings.Contains(c.Commands[1].Text, ">> ~/.bashrc") {
		t.Errorf("shell = %+v", c)
	}
	f.write(f.home+"/.profile", `eval "$(`+f.brew()+` shellenv)"`+"\n", 0o644)
	if c := checkShell(in, f.prefix, readProfile(in)); c.Status != StatusOK {
		t.Errorf("shell with .profile = %+v", c)
	}
	// On a Mac the same bash gets ~/.bash_profile.
	in.GOOS = "darwin"
	f2 := newFixture(t)
	in.Home = f2.home
	if c := checkShell(in, f.prefix, readProfile(in)); c.Items[0] != "~/.bash_profile" {
		t.Errorf("mac bash = %+v", c)
	}
}

func TestIntelHomebrewNextToANativeOne(t *testing.T) {
	f := newFixture(t)
	intel := filepath.Join(f.root, "usr-local")
	f.write(intel+"/bin/brew", "#!/bin/sh\n", 0o755)
	in := f.inputs()
	in.IntelPrefix = intel
	in.Path = f.prefix + "/bin:" + intel + "/bin"

	c := get(t, Run(in), CheckBrews)
	if c.Status != StatusWarning || c.Reason != "intelAndArm" {
		t.Errorf("brews = %+v", c)
	}
	// An Intel Mac with two Homebrews has no Rosetta leftover.
	in.Arch = "x86_64"
	if c := get(t, Run(in), CheckBrews); c.Reason != "" {
		t.Errorf("on Intel: %+v", c)
	}
	in.Arch = "arm64"
	// Two native ones are not it either.
	in.IntelPrefix = filepath.Join(f.root, "nowhere")
	if c := get(t, Run(in), CheckBrews); c.Reason != "" {
		t.Errorf("no Intel prefix: %+v", c)
	}
}

func TestReportSaysWhichBrewTheShellRunsFirst(t *testing.T) {
	f := newFixture(t)
	other := filepath.Join(f.root, "other")
	f.write(other+"/bin/brew", "#!/bin/sh\n", 0o755)
	in := f.inputs()
	in.Path = other + "/bin:" + f.prefix + "/bin"
	if r := Run(in); r.PathBrew != other+"/bin/brew" || r.Brew != f.brew() {
		t.Errorf("pathBrew = %q, brew = %q", r.PathBrew, r.Brew)
	}
	in.Path = "/usr/bin"
	if r := Run(in); r.PathBrew != "" {
		t.Errorf("pathBrew = %q", r.PathBrew)
	}
}

func TestProfileLinesFindsWhatNamesAHomebrew(t *testing.T) {
	f := newFixture(t)
	f.write(f.home+"/.zprofile", "# eval \"$(/usr/local/bin/brew shellenv)\"\neval \"$(/usr/local/bin/brew shellenv)\"\nexport PATH=\"$PATH:/usr/local/bin\"\n", 0o644)
	f.write(f.home+"/.zshrc", "\nsource /usr/local/Homebrew/x\neval \"$(/opt/homebrew/bin/brew shellenv)\"\n", 0o644)
	f.write(f.home+"/.bashrc", "eval \"$(/usr/local/bin/brew shellenv)\"\n", 0o644)
	got := ProfileLines("/bin/zsh", f.home, "/usr/local/bin/brew", "/usr/local/Homebrew")
	if len(got) != 2 || got[0].File != f.home+"/.zprofile" || got[0].Number != 2 || got[1].File != f.home+"/.zshrc" || got[1].Number != 2 {
		t.Errorf("lines = %+v", got)
	}
	if got := ProfileLines("/bin/zsh", f.home, "/opt/homebrew/bin/brew"); len(got) != 1 {
		t.Errorf("native lines = %+v", got)
	}
	if got := ProfileLines("/bin/zsh", "", "x"); len(got) != 0 {
		t.Errorf("no home = %+v", got)
	}
}

func TestShellLineForAPrefix(t *testing.T) {
	line, file := ShellLine("darwin", "/bin/zsh", "/opt/homebrew")
	if line != `eval "$(/opt/homebrew/bin/brew shellenv)"` || file != "~/.zprofile" {
		t.Errorf("%q in %q", line, file)
	}
	if _, file := ShellLine("darwin", "/bin/bash", "/opt/homebrew"); file != "~/.bash_profile" {
		t.Errorf("bash file = %q", file)
	}
}
