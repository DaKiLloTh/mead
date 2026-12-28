package envsync

import (
	"os"
	"path/filepath"
	"testing"
)

type mac struct {
	t      *testing.T
	home   string
	prefix string
}

func newMac(t *testing.T) *mac {
	t.Helper()
	root := t.TempDir()
	return &mac{t: t, home: filepath.Join(root, "home"), prefix: filepath.Join(root, "brew")}
}

func (m *mac) mkdir(p string) {
	m.t.Helper()
	if err := os.MkdirAll(p, 0o755); err != nil {
		m.t.Fatal(err)
	}
}

func (m *mac) keg(formula, version string) string {
	p := filepath.Join(m.prefix, "Cellar", formula, version)
	m.mkdir(p)
	return p
}

func (m *mac) link(manager, name, target string) {
	dir := filepath.Join(m.home, "."+manager, "versions")
	m.mkdir(dir)
	if err := os.Symlink(target, filepath.Join(dir, name)); err != nil {
		m.t.Fatal(err)
	}
}

func (m *mac) command(name string) {
	p := filepath.Join(m.prefix, "Library/Homebrew/cmd", name+".rb")
	m.mkdir(filepath.Dir(p))
	if err := os.WriteFile(p, []byte("# command"), 0o644); err != nil {
		m.t.Fatal(err)
	}
}

func (m *mac) inputs() Inputs {
	return Inputs{Home: m.home, Prefix: m.prefix, Getenv: func(string) string { return "" }}
}

func find(t *testing.T, ms []Manager, id string) Manager {
	t.Helper()
	for _, m := range ms {
		if m.ID == id {
			return m
		}
	}
	t.Fatalf("no %s in %v", id, ms)
	return Manager{}
}

func TestNothingInstalled(t *testing.T) {
	m := newMac(t)
	ms := Load(m.inputs())
	if len(ms) != 3 {
		t.Fatalf("managers = %d", len(ms))
	}
	for _, x := range ms {
		if x.Installed || x.Available || x.NeedsSync || len(x.Kegs) != 0 || x.Links == nil || x.Kegs == nil {
			t.Errorf("%s = %+v", x.ID, x)
		}
	}
}

func TestInstalledByFormulaProgramOrFolder(t *testing.T) {
	m := newMac(t)
	m.mkdir(filepath.Join(m.prefix, "Cellar/nodenv/1.5.0"))
	m.mkdir(filepath.Join(m.home, ".rbenv"))
	in := m.inputs()
	in.OnPath = func(p string) bool { return p == "pyenv" }
	ms := Load(in)
	for _, id := range []string{"nodenv", "pyenv", "rbenv"} {
		if !find(t, ms, id).Installed {
			t.Errorf("%s not found", id)
		}
	}
	if find(t, Load(m.inputs()), "pyenv").Installed {
		t.Error("pyenv found with nothing there")
	}
}

func TestCommandAvailability(t *testing.T) {
	m := newMac(t)
	m.command("nodenv-sync")
	ms := Load(m.inputs())
	if !find(t, ms, "nodenv").Available || find(t, ms, "pyenv").Available {
		t.Errorf("available = %v %v", find(t, ms, "nodenv").Available, find(t, ms, "pyenv").Available)
	}
	// An Intel prefix keeps Homebrew's code in its Homebrew folder.
	p := filepath.Join(m.prefix, "Homebrew/Library/Homebrew/cmd/rbenv-sync.rb")
	m.mkdir(filepath.Dir(p))
	if err := os.WriteFile(p, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if !find(t, Load(m.inputs()), "rbenv").Available {
		t.Error("rbenv-sync in the Homebrew folder not found")
	}
}

func TestKegStates(t *testing.T) {
	m := newMac(t)
	n22 := m.keg("node@22", "22.11.0")
	m.keg("node", "23.2.1_1")
	m.keg("node@20", "20.18.0")
	m.keg("nodejs-other", "9.9.9")
	m.link("nodenv", "22.11.0", n22)
	m.mkdir(filepath.Join(m.home, ".nodenv/versions/20.18.0")) // the user's own install
	got := find(t, Load(m.inputs()), "nodenv")
	want := map[string]string{
		"node@22 22.11.0": StateSynced,
		"node 23.2.1_1":   StateNotSynced,
		"node@20 20.18.0": StateBlocked,
	}
	if len(got.Kegs) != 3 {
		t.Fatalf("kegs = %+v", got.Kegs)
	}
	for _, k := range got.Kegs {
		if want[k.Formula+" "+k.Version] != k.State {
			t.Errorf("%s %s = %s", k.Formula, k.Version, k.State)
		}
		if k.Formula == "node" && k.Link != "23.2.1" {
			t.Errorf("link = %s (the revision is dropped)", k.Link)
		}
	}
	if !got.NeedsSync {
		t.Error("an unlinked keg needs a sync")
	}
	if got.Versions != filepath.Join(m.home, ".nodenv/versions") {
		t.Errorf("versions = %s", got.Versions)
	}
}

func TestBrokenLinksNeedASync(t *testing.T) {
	m := newMac(t)
	k := m.keg("python@3.13", "3.13.1")
	m.link("pyenv", "3.13.1", k)
	m.link("pyenv", "3.12.0", filepath.Join(m.prefix, "Cellar/python@3.12/3.12.0")) // uninstalled
	got := find(t, Load(m.inputs()), "pyenv")
	if got.Broken != 1 || !got.NeedsSync || len(got.Links) != 2 {
		t.Errorf("got %+v", got)
	}
	for _, l := range got.Links {
		if l.Broken != (l.Name == "3.12.0") {
			t.Errorf("link %+v", l)
		}
	}
	if got.Kegs[0].State != StateSynced {
		t.Errorf("keg = %+v", got.Kegs[0])
	}
}

func TestAllSyncedNeedsNothing(t *testing.T) {
	m := newMac(t)
	m.link("rbenv", "3.4.1", m.keg("ruby", "3.4.1"))
	if got := find(t, Load(m.inputs()), "rbenv"); got.NeedsSync {
		t.Errorf("got %+v", got)
	}
}

func TestRootFromEnvironment(t *testing.T) {
	m := newMac(t)
	in := m.inputs()
	alt := filepath.Join(m.home, "elsewhere")
	in.Getenv = func(k string) string {
		if k == "HOMEBREW_NODENV_ROOT" {
			return alt
		}
		return ""
	}
	got := find(t, Load(in), "nodenv")
	if got.Root != alt || got.Versions != filepath.Join(alt, "versions") {
		t.Errorf("got %+v", got)
	}
}

func TestLinkName(t *testing.T) {
	for in, want := range map[string]string{
		"22.11.0": "22.11.0", "3.13.1_2": "3.13.1", "3.4": "3.4.0", "7": "7.0.0", "head": "", "": "", "3.13.0-rc1": "3.13.0",
	} {
		if got := linkName("pyenv", in); got != want {
			t.Errorf("linkName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestCommandAndIDs(t *testing.T) {
	if Command("nodenv") != "nodenv-sync" || Command("pyenv") != "pyenv-sync" || Command("rbenv") != "rbenv-sync" {
		t.Error("commands")
	}
	for _, bad := range []string{"", "asdf", "nodenv-sync", "../x", "install"} {
		if Command(bad) != "" {
			t.Errorf("Command(%q) is not empty", bad)
		}
	}
	if len(IDs()) != 3 {
		t.Errorf("ids = %v", IDs())
	}
}

func TestLiveInputsReadsThisMac(t *testing.T) {
	in := LiveInputs()
	if in.Home == "" || in.OnPath == nil {
		t.Errorf("inputs = %+v", in)
	}
	if in.OnPath("definitely-not-a-program-xyz") {
		t.Error("found a program that isn't there")
	}
	if !in.OnPath("sh") {
		t.Error("sh is on every PATH")
	}
}
