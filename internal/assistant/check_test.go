package assistant

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// agentCopy puts a copy of one of the fake programs in a new folder.
func agentCopy(t *testing.T, bin, name string) (dir, path string) {
	t.Helper()
	dir = t.TempDir()
	data, err := os.ReadFile(bin)
	if err != nil {
		t.Fatal(err)
	}
	path = filepath.Join(dir, name)
	if err := os.WriteFile(path, data, 0o755); err != nil {
		t.Fatal(err)
	}
	return dir, path
}

func TestCheckWorks(t *testing.T) {
	log := filepath.Join(t.TempDir(), "agent.log")
	t.Setenv("FAKEAGENT_LOG", log)
	dir, path := agentCopy(t, fakeBin, "my-agent")
	for _, command := range []string{path, "my-agent"} {
		r := Check(context.Background(), Agent{Name: "Mine", Path: command, Args: []string{"--acp"}}, []string{dir}, "9.9")
		if !r.OK || r.Reason != "" || r.Name != "Fake Agent" {
			t.Fatalf("check %q = %+v", command, r)
		}
	}
	b, _ := os.ReadFile(log)
	got := string(b)
	// It only does the handshake and opens a session with no tools.
	if !strings.Contains(got, "started --acp") || !strings.Contains(got, `"mcpServers":[]`) || strings.Contains(got, "session/prompt") {
		t.Errorf("agent saw:\n%s", got)
	}
	if !strings.Contains(got, `"version":"9.9"`) {
		t.Errorf("version not sent:\n%s", got)
	}
}

func TestCheckStopsTheAgent(t *testing.T) {
	dir, _ := agentCopy(t, fakeBin, "fake")
	if r := Check(context.Background(), Agent{Path: "fake"}, []string{dir}, ""); !r.OK {
		t.Fatalf("check = %+v", r)
	}
	// Nothing is left running: a second check works the same way, and the
	// program's folder has no leftovers.
	if r := Check(context.Background(), Agent{Path: "fake"}, []string{dir}, ""); !r.OK {
		t.Fatalf("check = %+v", r)
	}
	out, _ := exec.Command("pgrep", "-f", dir).Output()
	if strings.TrimSpace(string(out)) != "" {
		t.Errorf("still running: %s", out)
	}
}

func TestCheckNeedsSignIn(t *testing.T) {
	t.Setenv("FAKEAGENT_AUTH", "1")
	dir, _ := agentCopy(t, fakeBin, "fake")
	r := Check(context.Background(), Agent{Path: "fake"}, []string{dir}, "")
	if !r.OK || r.Reason != ReasonSignIn || r.Name != "Fake Agent" {
		t.Errorf("check = %+v", r)
	}
}

func TestCheckNotFound(t *testing.T) {
	dir := t.TempDir()
	for _, command := range []string{"", "   ", "nothing-here", filepath.Join(dir, "missing"), "~/definitely/not/here"} {
		if r := Check(context.Background(), Agent{Path: command}, []string{dir}, ""); r.OK || r.Reason != ReasonNotFound {
			t.Errorf("check %q = %+v", command, r)
		}
	}
}

func TestCheckNotExecutable(t *testing.T) {
	dir := t.TempDir()
	plain := filepath.Join(dir, "plain")
	os.WriteFile(plain, []byte("text"), 0o644)
	// A folder is not a program either.
	for _, command := range []string{plain, "plain", dir} {
		if r := Check(context.Background(), Agent{Path: command}, []string{dir}, ""); r.OK || r.Reason != ReasonNotExecutable {
			t.Errorf("check %q = %+v", command, r)
		}
	}
	// Marked runnable, but the system can't run it.
	bad := filepath.Join(dir, "bad")
	os.WriteFile(bad, []byte("\x00\x01 not a program"), 0o755)
	if r := Check(context.Background(), Agent{Path: bad}, nil, ""); r.OK || r.Reason != ReasonNotExecutable || r.Detail == "" {
		t.Errorf("check bad = %+v", r)
	}
}

func TestCheckNotAnACPAgent(t *testing.T) {
	dir, path := agentCopy(t, notACPBin, "notacp")
	r := Check(context.Background(), Agent{Path: path}, []string{dir}, "")
	if r.OK || r.Reason != ReasonNotACP || r.Detail != "notacp: this is not an agent" {
		t.Errorf("check = %+v", r)
	}
	// A program that answers like an MCP server speaks JSON-RPC, but not ACP.
	t.Setenv("FAKEAGENT_MCP", "1")
	_, mcp := agentCopy(t, fakeBin, "mcp")
	if r := Check(context.Background(), Agent{Path: mcp}, nil, ""); r.OK || r.Reason != ReasonNotACP {
		t.Errorf("mcp check = %+v", r)
	}
}

func TestCheckTimesOut(t *testing.T) {
	old := checkTimeout
	checkTimeout = 300 * time.Millisecond
	defer func() { checkTimeout = old }()
	_, path := agentCopy(t, hangBin, "hang")
	start := time.Now()
	r := Check(context.Background(), Agent{Path: path}, nil, "")
	if r.OK || r.Reason != ReasonTimeout {
		t.Errorf("check = %+v", r)
	}
	if time.Since(start) > 5*time.Second {
		t.Errorf("took %v", time.Since(start))
	}
	// The hanging program was stopped.
	out, _ := exec.Command("pgrep", "-f", path).Output()
	if strings.TrimSpace(string(out)) != "" {
		t.Errorf("still running: %s", out)
	}
}

func TestCheckCancelled(t *testing.T) {
	_, path := agentCopy(t, hangBin, "hang")
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(100*time.Millisecond, cancel)
	if r := Check(ctx, Agent{Path: path}, nil, ""); r.OK || r.Reason != ReasonTimeout {
		t.Errorf("check = %+v", r)
	}
}

func TestCustomAgentGetsMeadPathAndKeepsHome(t *testing.T) {
	log := filepath.Join(t.TempDir(), "agent.log")
	t.Setenv("FAKEAGENT_LOG", log)
	t.Setenv("FAKEAGENT_ENV", "MY_KEY")
	t.Setenv("HOME", "/Users/someone")
	dir, path := agentCopy(t, fakeBin, "custom-bin")
	extra := t.TempDir()
	a := Agent{Name: "Mine", Path: path, Env: map[string]string{"MY_KEY": "secret", "PATH": "/custom/bin"}}
	if r := Check(context.Background(), a, []string{extra, dir}, ""); !r.OK {
		t.Fatalf("check = %+v", r)
	}
	b, _ := os.ReadFile(log)
	got := string(b)
	for _, want := range []string{"env MY_KEY=secret", "home /Users/someone", "path " + extra + ":" + dir + ":/custom/bin"} {
		if !strings.Contains(got, want) {
			t.Errorf("agent log missing %q:\n%s", want, got)
		}
	}
}

func TestResolveCustom(t *testing.T) {
	dir, path := agentCopy(t, fakeBin, "tool")
	if a := ResolveCustom(Agent{ID: "custom-x", Path: "tool"}, []string{dir}); a.Path != path || a.Source != SourceCustom {
		t.Errorf("resolved = %+v", a)
	}
	if a := ResolveCustom(Agent{Path: "missing"}, []string{dir}); a.Path != "missing" || a.Source != SourceCustom {
		t.Errorf("unresolved = %+v", a)
	}
	home, _ := os.UserHomeDir()
	if _, err := resolveCommand("~/nothing-at-all-here", nil); err == nil || err.Error() != ReasonNotFound {
		t.Errorf("tilde err = %v (home %s)", err, home)
	}
}

func TestManagerListsCustomAndZedAgentsAndStartsACustomOne(t *testing.T) {
	r := newRig(t)
	home := t.TempDir()
	r.m.opts.Home = func() string { return home }
	dir, _ := agentCopy(t, fakeBin, "mine")
	r.m.opts.Dirs = func() []string { return []string{r.dir, dir} }
	r.m.opts.Custom = func() []Agent {
		return []Agent{{ID: "custom-mine", Name: "Mine", Path: "mine", Args: []string{"--flag"}}}
	}
	ids := []string{}
	for _, a := range r.m.Agents() {
		ids = append(ids, a.ID+":"+a.Source)
	}
	if strings.Join(ids, ",") != "claude:,custom-mine:custom" {
		t.Fatalf("agents = %v", ids)
	}
	if err := r.m.Start(context.Background(), "custom-mine"); err != nil {
		t.Fatal(err)
	}
	if got := r.agentLog(); !strings.Contains(got, "started --flag") {
		t.Errorf("log:\n%s", got)
	}
}

func TestIsolatedDirs(t *testing.T) {
	t.Setenv("MEAD_DRY_RUN", "")
	t.Setenv(DirsEnv, "")
	os.Unsetenv(DirsEnv)
	if dirs, ok := IsolatedDirs(); ok || dirs != nil {
		t.Errorf("unset = %v, %v", dirs, ok)
	}
	// Only absolute folders count, once each.
	t.Setenv(DirsEnv, "/a:relative::/b:/a")
	if dirs, ok := IsolatedDirs(); !ok || strings.Join(dirs, ",") != "/a,/b" {
		t.Errorf("set = %v, %v", dirs, ok)
	}
	// Set but empty means search nothing.
	t.Setenv(DirsEnv, "")
	if dirs, ok := IsolatedDirs(); !ok || len(dirs) != 0 {
		t.Errorf("empty = %v, %v", dirs, ok)
	}
	// In dry run without it, nothing is searched.
	os.Unsetenv(DirsEnv)
	t.Setenv("MEAD_DRY_RUN", "1")
	if dirs, ok := IsolatedDirs(); !ok || len(dirs) != 0 {
		t.Errorf("dry run = %v, %v", dirs, ok)
	}
}
