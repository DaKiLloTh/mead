package brew

import (
	"errors"
	"os"
	"slices"
	"strings"
	"testing"
)

func TestCheckTapURL(t *testing.T) {
	for _, ok := range []string{
		"https://gitlab.com/acme/homebrew-tools.git",
		"https://git.example.com:8443/~sam/tools",
		"http://10.0.0.5/tools.git",
		"https://[::1]/tools.git",
		"ssh://git@gitlab.com:2222/acme/tools.git",
		"ssh://gitlab.com/acme/tools.git",
		"git@gitlab.com:acme/tools.git",
		"git@host:~/tools",
	} {
		if err := CheckTapURL(ok); err != nil {
			t.Errorf("%s: %v", ok, err)
		}
	}
	for address, want := range map[string]error{
		"":                                 ErrTapURLInvalid,
		"not a url":                        ErrTapURLInvalid,
		"acme/tools":                       ErrTapURLInvalid,
		"/Users/sam/tools":                 ErrTapURLInvalid,
		"--force":                          ErrTapURLInvalid,
		"--upload-pack=touch /tmp/x":       ErrTapURLInvalid,
		"-oProxyCommand=x@host:path":       ErrTapURLInvalid,
		"git@-oProxyCommand=x:path":        ErrTapURLInvalid,
		"ssh://-oProxyCommand=x/path":      ErrTapURLInvalid,
		"ssh://-ox@host/path":              ErrTapURLInvalid,
		"ext::sh -c whoami":                ErrTapURLInvalid,
		"ext::whoami":                      ErrTapURLInvalid,
		"ext::https://example.com/a":       ErrTapURLInvalid,
		"git@host::path":                   ErrTapURLInvalid,
		"file:///Users/sam/tools":          ErrTapURLInvalid,
		"git://example.com/tools":          ErrTapURLInvalid,
		"https://":                         ErrTapURLInvalid,
		"https://example.com":              ErrTapURLInvalid,
		"https://example.com/":             ErrTapURLInvalid,
		"https://example.com/a?token=b":    ErrTapURLInvalid,
		"https://example.com/a#b":          ErrTapURLInvalid,
		"https://example.com/a\n--force":   ErrTapURLInvalid,
		"https://example.com\\@evil.com/a": ErrTapURLInvalid,
		"https://me:secret@example.com/":   ErrTapURLPassword,
		"https://token@example.com/a.git":  ErrTapURLPassword,
		"ssh://git:secret@example.com/a":   ErrTapURLPassword,
	} {
		err := CheckTapURL(address)
		if !errors.Is(err, want) {
			t.Errorf("%q: got %v, want %v", address, err, want)
		}
		if err != nil && strings.Contains(err.Error(), "secret") {
			t.Errorf("the reason repeats the password: %v", err)
		}
	}
}

func TestTapAddArgs(t *testing.T) {
	const address = "https://gitlab.com/acme/tools.git"
	got, err := TapAddArgs("acme/tools", address, false)
	if want := []string{"tap", "acme/tools", address}; err != nil || !slices.Equal(got, want) {
		t.Errorf("got %q, %v", got, err)
	}
	got, err = TapAddArgs("acme/tools", address, true)
	if want := []string{"tap", "--custom-remote", "acme/tools", address}; err != nil || !slices.Equal(got, want) {
		t.Errorf("got %q, %v", got, err)
	}
	if _, err := TapAddArgs("--force", address, false); err == nil {
		t.Error("want an error for a bad name")
	}
	if _, err := TapAddArgs("acme/tools", "--force", false); err == nil {
		t.Error("want an error for a bad address")
	}
}

func TestTapURLEnv(t *testing.T) {
	t.Setenv("HOMEBREW_SSH_CONFIG_PATH", "/my/ssh config")
	env, cleanup, err := TapURLEnv()
	if err != nil {
		t.Fatal(err)
	}
	// The last one wins when a variable is set twice.
	path := strings.TrimPrefix(env[len(env)-1], "HOMEBREW_SSH_CONFIG_PATH=")
	config, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if want := "BatchMode yes\nConnectTimeout 15\nInclude \"/my/ssh config\"\n"; string(config) != want {
		t.Errorf("got %q, want %q", config, want)
	}
	cleanup()
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Errorf("still there after cleanup: %v", err)
	}
}

func TestTapURLEnvWithoutTempDir(t *testing.T) {
	t.Setenv("TMPDIR", "/does/not/exist")
	if _, _, err := TapURLEnv(); err == nil {
		t.Error("want an error")
	}
}

func TestBatchSSHConfigKeepsTheUsualFiles(t *testing.T) {
	got := batchSSHConfig("")
	if !strings.HasPrefix(got, "BatchMode yes\n") || !strings.Contains(got, "~/.ssh/config") || !strings.Contains(got, "/etc/ssh/ssh_config") {
		t.Errorf("got %q", got)
	}
}
