package brew

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func testEnvFiles(t *testing.T, system, prefix, user string, env map[string]string) envFiles {
	t.Helper()
	dir := t.TempDir()
	f := envFiles{
		system: filepath.Join(dir, "system.env"),
		prefix: filepath.Join(dir, "prefix.env"),
		user:   filepath.Join(dir, "home/.homebrew/brew.env"),
		getenv: func(name string) string { return env[name] },
	}
	for path, content := range map[string]string{f.system: system, f.prefix: prefix, f.user: user} {
		if content == "" {
			continue
		}
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return f
}

func setting(t *testing.T, f envFiles, name string) Setting {
	t.Helper()
	all, err := f.read()
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range all.Settings {
		if s.Name == name {
			return s
		}
	}
	t.Fatalf("no %s", name)
	return Setting{}
}

func userFile(t *testing.T, f envFiles) string {
	t.Helper()
	raw, err := os.ReadFile(f.user)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestSettingsDefaultsWithNoFiles(t *testing.T) {
	f := testEnvFiles(t, "", "", "", nil)
	all, err := f.read()
	if err != nil {
		t.Fatal(err)
	}
	if all.Path != f.user || len(all.Settings) != len(settingNames) {
		t.Fatalf("got %+v", all)
	}
	for _, s := range all.Settings {
		if s.Value != "" || s.Enabled || s.InUserFile || s.LockedBy != "" {
			t.Errorf("want the default, got %+v", s)
		}
	}
}

func TestSettingsLayering(t *testing.T) {
	const days = envCacheDays
	cases := []struct {
		name                 string
		system, prefix, user string
		env                  map[string]string
		value                string
		locked               bool
	}{
		{name: "environment", env: map[string]string{days: "5"}, value: "5"},
		{name: "system beats environment", env: map[string]string{days: "5"}, system: days + "=10\n", value: "10"},
		{name: "prefix beats system", system: days + "=10\n", prefix: days + "=20\n", value: "20"},
		{name: "user beats prefix", prefix: days + "=20\n", user: days + "=30\n", value: "30"},
		{name: "system takes priority", system: envSystemPriority + "=1\n" + days + "=10\n", user: days + "=30\n", value: "10", locked: true},
		{name: "priority from the environment", env: map[string]string{envSystemPriority: "1"}, system: days + "=10\n", user: days + "=30\n", value: "10", locked: true},
		{name: "priority without this setting", system: envSystemPriority + "=1\n", user: days + "=30\n", value: "30"},
		{name: "last line wins", user: days + "=30\n  " + days + "=40  \n", value: "40"},
		{name: "commented out", user: "#" + days + "=30\n", value: ""},
		{name: "brew skips a last line with no newline", user: days + "=30", value: ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			f := testEnvFiles(t, tc.system, tc.prefix, tc.user, tc.env)
			s := setting(t, f, days)
			if s.Value != tc.value || (s.LockedBy == f.system) != tc.locked {
				t.Errorf("got %+v, want value %q, locked %v", s, tc.value, tc.locked)
			}
			if tc.locked && f.set(days, "50") == nil {
				t.Error("want an error when changing a locked setting")
			}
		})
	}
}

func TestSettingEnabled(t *testing.T) {
	cases := []struct {
		name, value string
		want        bool
	}{
		{envKeepOldVersions, "", false},
		{envKeepOldVersions, "1", true},
		{envKeepOldVersions, "0", true},
		{envDontQuitApps, "", false},
		{envDontQuitApps, "1", true},
		{envDontQuitApps, "0", false},
		{envDontQuitApps, "False", false},
	}
	for _, tc := range cases {
		if got := settingEnabled(tc.name, tc.value); got != tc.want {
			t.Errorf("%s=%s: got %v", tc.name, tc.value, got)
		}
	}
}

func TestSetKeepsOtherLines(t *testing.T) {
	const before = "# my settings\n\n  HOMEBREW_GITHUB_API_TOKEN=\"abc\"  \nHOMEBREW_CLEANUP_MAX_AGE_DAYS=30\nOTHER=x\nHOMEBREW_CLEANUP_MAX_AGE_DAYS=31\n# end"
	f := testEnvFiles(t, "", "", before, nil)
	if err := f.set(envCacheDays, "60"); err != nil {
		t.Fatal(err)
	}
	want := "# my settings\n\n  HOMEBREW_GITHUB_API_TOKEN=\"abc\"  \nHOMEBREW_CLEANUP_MAX_AGE_DAYS=60\nOTHER=x\n# end\n"
	if got := userFile(t, f); got != want {
		t.Errorf("got %q, want %q", got, want)
	}
	if err := f.reset(envCacheDays); err != nil {
		t.Fatal(err)
	}
	want = "# my settings\n\n  HOMEBREW_GITHUB_API_TOKEN=\"abc\"  \nOTHER=x\n# end\n"
	if got := userFile(t, f); got != want {
		t.Errorf("after reset: got %q, want %q", got, want)
	}
}

func TestSetCreatesAPrivateFile(t *testing.T) {
	f := testEnvFiles(t, "", "", "", nil)
	if err := f.set(envKeepOldVersions, "1"); err != nil {
		t.Fatal(err)
	}
	if got := userFile(t, f); got != "HOMEBREW_NO_INSTALL_CLEANUP=1\n" {
		t.Errorf("got %q", got)
	}
	info, err := os.Stat(f.user)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("mode %v, want 0600", info.Mode().Perm())
	}
	left, _ := filepath.Glob(filepath.Join(filepath.Dir(f.user), ".brew.env-*"))
	if len(left) > 0 {
		t.Errorf("left behind %v", left)
	}
}

func TestTurningOffOverridesAnotherFile(t *testing.T) {
	f := testEnvFiles(t, "", envKeepOldVersions+"=1\n", "", nil)
	if !setting(t, f, envKeepOldVersions).Enabled {
		t.Fatal("want it on from the prefix file")
	}
	if err := f.set(envKeepOldVersions, ""); err != nil {
		t.Fatal(err)
	}
	if s := setting(t, f, envKeepOldVersions); s.Enabled || !s.InUserFile {
		t.Errorf("want it off from the user file, got %+v", s)
	}
	if err := f.reset(envKeepOldVersions); err != nil {
		t.Fatal(err)
	}
	if !setting(t, f, envKeepOldVersions).Enabled {
		t.Error("want the prefix file to apply again")
	}
}

func TestSetKeepsSymlinkAndMode(t *testing.T) {
	f := testEnvFiles(t, "", "", "", nil)
	target := filepath.Join(t.TempDir(), "dotfiles.env")
	if err := os.WriteFile(target, []byte("# mine\n"), 0o640); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Dir(f.user), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, f.user); err != nil {
		t.Fatal(err)
	}
	if err := f.set(envDontQuitApps, "1"); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Lstat(f.user); err != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Error("the symlink was replaced")
	}
	raw, err := os.ReadFile(target)
	if err != nil || string(raw) != "# mine\nHOMEBREW_NO_UPGRADE_QUIT_CASKS=1\n" {
		t.Errorf("got %q, %v", raw, err)
	}
	if info, _ := os.Stat(target); info.Mode().Perm() != 0o640 {
		t.Errorf("mode changed to %v", info.Mode().Perm())
	}
}

func TestSetRejectsBadValues(t *testing.T) {
	f := testEnvFiles(t, "", "", "", nil)
	for _, v := range []string{"-5", "0", "", "ten", "1.5", "3\nHOMEBREW_X=1"} {
		if f.set(envCacheDays, v) == nil {
			t.Errorf("%q days: want an error", v)
		}
	}
	if f.set(envKeepOldVersions, "yes\nX=1") == nil || f.set("HOMEBREW_GITHUB_API_TOKEN", "1") == nil || f.reset("PATH") == nil {
		t.Error("want an error for other values and names")
	}
	if err := f.reset(envCacheDays); err != nil {
		t.Errorf("resetting something that isn't set: %v", err)
	}
	if _, err := os.Stat(f.user); !os.IsNotExist(err) {
		t.Error("nothing should have been written")
	}
}

func TestUnreadableFileIsNotOverwritten(t *testing.T) {
	f := testEnvFiles(t, "", "", "", nil)
	if err := os.MkdirAll(f.user, 0o755); err != nil { // a folder can't be read as a file
		t.Fatal(err)
	}
	if _, err := f.read(); err == nil {
		t.Error("want a read error")
	}
	if f.set(envCacheDays, "5") == nil || f.reset(envCacheDays) == nil {
		t.Error("want an error")
	}
}

func TestUserConfigDir(t *testing.T) {
	env := func(m map[string]string) func(string) string { return func(k string) string { return m[k] } }
	for want, e := range map[string]map[string]string{
		"/home/me/.homebrew": nil,
		"/xdg/homebrew":      {"XDG_CONFIG_HOME": "/xdg", "HOMEBREW_XDG_CONFIG_HOME": "/other"},
		"/other/homebrew":    {"HOMEBREW_XDG_CONFIG_HOME": "/other"},
	} {
		if got := userConfigDir("/home/me", env(e)); got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	}
}

func TestMirrorAndProxyValidation(t *testing.T) {
	f := testEnvFiles(t, "", "", "", nil)
	good := map[string]string{
		envBottleDomain: "https://mirrors.ustc.edu.cn/homebrew-bottles",
		envAPIDomain:    "https://mirrors.ustc.edu.cn/homebrew-bottles/api",
		envBrewGit:      "https://mirrors.ustc.edu.cn/brew.git",
		envHTTPSProxy:   "http://127.0.0.1:7890",
		envAllProxy:     "socks5://user:pw@proxy.example:1080",
	}
	for name, v := range good {
		if err := f.set(name, v); err != nil {
			t.Errorf("%s=%s: %v", name, v, err)
		}
	}
	for _, name := range mirrorSettings {
		for _, v := range []string{"", "http://mirror.example", "ftp://mirror.example", "mirror.example", "https://", "https://a b",
			"https://m.example/\"x", "https://m.example/$(id)", "https://m.example/?a=1", "https://m.example/#x", "https://m.example\nHOMEBREW_X=1"} {
			if f.set(name, v) == nil {
				t.Errorf("%s=%q: want an error", name, v)
			}
		}
	}
	for _, name := range proxySettings {
		for _, v := range []string{"", "127.0.0.1:7890", "file:///x", "http://", "http://h;rm"} {
			if f.set(name, v) == nil {
				t.Errorf("%s=%q: want an error", name, v)
			}
		}
	}
	got := userFile(t, f)
	if !strings.Contains(got, "https_proxy=http://127.0.0.1:7890\n") || strings.Contains(got, "HTTPS_PROXY") {
		t.Errorf("lowercase proxy names expected, got %q", got)
	}
	if s := setting(t, f, envBottleDomain); s.Value != good[envBottleDomain] || !s.InUserFile {
		t.Errorf("got %+v", s)
	}
	for _, name := range append(slices.Clone(mirrorSettings), proxySettings...) {
		if err := f.reset(name); err != nil {
			t.Errorf("reset %s: %v", name, err)
		}
	}
	if got := userFile(t, f); strings.TrimSpace(got) != "" {
		t.Errorf("after reset: %q", got)
	}
}

func TestMirrorLockedBySystemFile(t *testing.T) {
	f := testEnvFiles(t, "HOMEBREW_SYSTEM_ENV_TAKES_PRIORITY=1\nHOMEBREW_BOTTLE_DOMAIN=https://corp.example/b\n", "", "", nil)
	if s := setting(t, f, envBottleDomain); s.LockedBy != f.system {
		t.Errorf("got %+v", s)
	}
	if f.set(envBottleDomain, "https://mirrors.ustc.edu.cn/homebrew-bottles") == nil {
		t.Error("want an error")
	}
}
