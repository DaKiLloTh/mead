package brew

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestServiceEnvPath(t *testing.T) {
	for name, want := range map[string]string{
		"redis":         "/c/services/redis.env",
		"postgresql@16": "/c/services/postgresql@16.env",
		"openssl@1.1":   "/c/services/openssl@1.1.env",
	} {
		got, err := serviceEnvPath("/c", name)
		if err != nil || got != want {
			t.Errorf("%s: got %q, %v", name, got, err)
		}
	}
	for _, name := range []string{"", "../x", "a/b", "homebrew/core/redis", "-x", "a..b", ".hidden", "a b"} {
		if _, err := serviceEnvPath("/c", name); err == nil {
			t.Errorf("%q: want an error", name)
		}
	}
}

func TestCheckServiceEnv(t *testing.T) {
	good := "# comment\n\nPORT=6380\n  TZ = UTC  \nEMPTY=\nQUOTED=\"a b\"\nURL=http://x/?a=b=c\n"
	if err := CheckServiceEnv(good); err != nil {
		t.Errorf("good text: %v", err)
	}
	for text, want := range map[string]string{
		"PORT":               "line 1",
		"A=1\nnot a pair\n":  "line 2",
		"1BAD=x":             "line 1",
		"BAD-NAME=x":         "line 1",
		"=value":             "line 1",
		"A=1\n\n  B C=2":     "line 3",
		"export A=1":         "line 1",
		"# ok\nA=1\nA B=2\n": "line 3",
	} {
		err := CheckServiceEnv(text)
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%q: got %v, want %s", text, err, want)
		}
	}
}

func TestWriteServiceEnv(t *testing.T) {
	dir := t.TempDir()
	path, err := serviceEnvPath(filepath.Join(dir, "home/.homebrew"), "redis")
	if err != nil {
		t.Fatal(err)
	}
	if got, err := readServiceEnv(path); err != nil || got.Exists || got.Text != "" || got.Path != path {
		t.Errorf("before: %+v, %v", got, err)
	}
	if err := writeServiceEnv(path, "# note\nPORT=6380\r\nTZ=UTC"); err != nil {
		t.Fatal(err)
	}
	got, err := readServiceEnv(path)
	if err != nil || !got.Exists || got.Text != "# note\nPORT=6380\nTZ=UTC\n" {
		t.Errorf("after: %+v, %v", got, err)
	}
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Errorf("mode %v", info.Mode().Perm())
	}
	entries, _ := os.ReadDir(filepath.Dir(path))
	if len(entries) != 1 {
		t.Errorf("temp files left behind: %v", entries)
	}
}

func TestWriteServiceEnvFixesLooseMode(t *testing.T) {
	path := filepath.Join(t.TempDir(), "services/redis.env")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("A=1\n"), 0o664); err != nil {
		t.Fatal(err)
	}
	if err := writeServiceEnv(path, "A=2\n"); err != nil {
		t.Fatal(err)
	}
	// Homebrew ignores a group-writable file.
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Errorf("mode %v", info.Mode().Perm())
	}
}

func TestWriteServiceEnvRefusesBadTextAndKeepsFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "services/redis.env")
	if err := writeServiceEnv(path, "A=1\n"); err != nil {
		t.Fatal(err)
	}
	if err := writeServiceEnv(path, "A=2\nbroken\n"); err == nil {
		t.Fatal("want an error")
	}
	if raw, _ := os.ReadFile(path); string(raw) != "A=1\n" {
		t.Errorf("file changed: %q", raw)
	}
}

func TestWriteServiceEnvEmptyRemovesFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "services/redis.env")
	if err := writeServiceEnv(path, "   \n\n"); err != nil {
		t.Errorf("nothing to remove: %v", err)
	}
	if err := writeServiceEnv(path, "A=1\n"); err != nil {
		t.Fatal(err)
	}
	if err := writeServiceEnv(path, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Error("file should be gone")
	}
}

func TestReadServiceEnvUnreadable(t *testing.T) {
	dir := t.TempDir()
	if _, err := readServiceEnv(dir); err == nil { // a folder can't be read as a file
		t.Error("want a read error")
	}
}
