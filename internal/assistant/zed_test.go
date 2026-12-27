package assistant

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// zedTree makes a fake copy of Zed's folder of downloaded agents in a new
// home. Nothing in it is a real agent: the programs are shell scripts that do
// nothing.
func zedTree(t *testing.T) (home, root string) {
	t.Helper()
	home = t.TempDir()
	root = zedRegistry(home)
	if err := os.MkdirAll(filepath.Join(root, "icons"), 0o755); err != nil {
		t.Fatal(err)
	}
	return home, root
}

func zedProgramFile(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
}

func TestDetectZedPicksTheNewestVersionAndNamesTheSource(t *testing.T) {
	home, root := zedTree(t)
	registry := `{"version":"1","agents":[
	 {"id":"claude-acp","name":"Claude Agent","distribution":{"binary":{
	   "darwin-aarch64":{"cmd":"./claude-agent-acp"},"darwin-x86_64":{"cmd":"./claude-agent-acp"}}}},
	 {"id":"tool-acp","name":"Tool","distribution":{"binary":{
	   "darwin-aarch64":{"cmd":"./tool","args":["--acp"]},"darwin-x86_64":{"cmd":"./tool","args":["--acp"]}}}}]}`
	os.WriteFile(filepath.Join(root, "registry.json"), []byte(registry), 0o644)
	for _, v := range []string{"v_0.9.0_aa_bb", "v_0.118.1_aa_bb", "v_0.12.0_aa_bb"} {
		zedProgramFile(t, filepath.Join(root, "claude-acp", v, "claude-agent-acp"))
		zedProgramFile(t, filepath.Join(root, "claude-acp", v, "claude")) // the program inside is not the adapter
	}
	zedProgramFile(t, filepath.Join(root, "tool-acp", "v_1.0.0_x_y", "tool"))
	// Lock and lease files, the icons and the npx folder are not agents.
	os.WriteFile(filepath.Join(root, "claude-acp", "install.lock"), nil, 0o644)
	os.WriteFile(filepath.Join(root, "claude-acp", "v_0.118.1_aa_bb.lease"), nil, 0o644)
	zedProgramFile(t, filepath.Join(root, "npx", "claude-acp", "bin"))

	got := DetectZed(home)
	if len(got) != 2 {
		t.Fatalf("agents = %+v", got)
	}
	c := got[0]
	if c.ID != "zed-claude-acp" || c.Name != "Claude Agent" || c.Source != SourceZed ||
		c.Path != filepath.Join(root, "claude-acp", "v_0.118.1_aa_bb", "claude-agent-acp") || len(c.Args) != 0 {
		t.Errorf("claude = %+v", c)
	}
	if got[1].ID != "zed-tool-acp" || strings.Join(got[1].Args, " ") != "--acp" {
		t.Errorf("tool = %+v", got[1])
	}
}

func TestDetectZedWithoutARegistryFileFindsByName(t *testing.T) {
	home, root := zedTree(t)
	zedProgramFile(t, filepath.Join(root, "codex-acp", "v_2.1.0_a_b", "codex-acp"))
	zedProgramFile(t, filepath.Join(root, "other", "v_1.0.0_a_b", "unrelated"))
	got := DetectZed(home)
	if len(got) != 1 || got[0].ID != "zed-codex-acp" || got[0].Name != "codex-acp" {
		t.Errorf("agents = %+v", got)
	}
}

func TestDetectZedIgnoresWhatItCannotRun(t *testing.T) {
	home, root := zedTree(t)
	os.MkdirAll(filepath.Join(root, "empty"), 0o755)
	os.MkdirAll(filepath.Join(root, "noversion", "latest"), 0o755)
	os.MkdirAll(filepath.Join(root, "badversion", "v_x.y_a_b"), 0o755)
	os.MkdirAll(filepath.Join(root, "notrunnable", "v_1.0.0_a_b"), 0o755)
	os.WriteFile(filepath.Join(root, "notrunnable", "v_1.0.0_a_b", "notrunnable"), []byte("x"), 0o644)
	// A registry entry can't point outside the version folder.
	os.WriteFile(filepath.Join(root, "registry.json"), []byte(`{"agents":[{"id":"escape","distribution":{"binary":{"darwin-aarch64":{"cmd":"../../x"},"darwin-x86_64":{"cmd":"../../x"}}}}]}`), 0o644)
	zedProgramFile(t, filepath.Join(root, "escape", "x"))
	os.MkdirAll(filepath.Join(root, "escape", "v_1.0.0_a_b"), 0o755)
	if got := DetectZed(home); len(got) != 0 {
		t.Errorf("agents = %+v", got)
	}
	if got := DetectZed(""); got == nil || len(got) != 0 {
		t.Errorf("blank home = %#v", got)
	}
	if got := DetectZed(t.TempDir()); got == nil || len(got) != 0 {
		t.Errorf("no zed = %#v", got)
	}
	// A broken registry.json is ignored.
	os.WriteFile(filepath.Join(root, "registry.json"), []byte("{broken"), 0o644)
	zedProgramFile(t, filepath.Join(root, "ok-acp", "v_1.0.0_a_b", "ok-acp"))
	if got := DetectZed(home); len(got) != 1 || got[0].ID != "zed-ok-acp" {
		t.Errorf("agents = %+v", got)
	}
}

func TestVersionOrder(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"v_0.118.1_a_b", "v_0.12.0_a_b", 1},
		{"v_1.0_a_b", "v_1.0.0_a_b", 0},
		{"v_2.0.0_a_b", "v_10.0.0_a_b", -1},
	}
	for _, c := range cases {
		if got := compareVersions(versionParts(c.a), versionParts(c.b)); got != c.want {
			t.Errorf("%s vs %s = %d", c.a, c.b, got)
		}
	}
	if versionParts("latest") != nil || versionParts("v_x_a") != nil || versionParts("v") != nil {
		t.Error("read a version from something that is not one")
	}
	// Equal versions: the later name wins, so the choice doesn't depend on the order of the disk.
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "v_1.0.0_a_b"), 0o755)
	os.MkdirAll(filepath.Join(dir, "v_1.0.0_b_b"), 0o755)
	if got := newestVersion(dir); got != "v_1.0.0_b_b" {
		t.Errorf("newest = %q", got)
	}
}
