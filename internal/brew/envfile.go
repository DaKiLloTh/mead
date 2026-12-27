package brew

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"mead/internal/dryrun"
)

// The Homebrew settings mead can change. Homebrew reads them from brew.env.
const (
	envKeepOldVersions = "HOMEBREW_NO_INSTALL_CLEANUP"
	envCacheDays       = "HOMEBREW_CLEANUP_MAX_AGE_DAYS"
	envDontQuitApps    = "HOMEBREW_NO_UPGRADE_QUIT_CASKS"

	// Mirrors and proxies. bin/brew loads these lowercase proxy names from
	// brew.env but not the uppercase ones.
	envBottleDomain = "HOMEBREW_BOTTLE_DOMAIN"
	envAPIDomain    = "HOMEBREW_API_DOMAIN"
	envBrewGit      = "HOMEBREW_BREW_GIT_REMOTE"
	envHTTPSProxy   = "https_proxy"
	envAllProxy     = "all_proxy"

	envSystemPriority = "HOMEBREW_SYSTEM_ENV_TAKES_PRIORITY"
)

var settingNames = []string{
	envKeepOldVersions, envCacheDays, envDontQuitApps,
	envBottleDomain, envAPIDomain, envBrewGit, envHTTPSProxy, envAllProxy,
}

// mirrorSettings take an https URL.
var mirrorSettings = []string{envBottleDomain, envAPIDomain, envBrewGit}

// proxySettings take a proxy URL.
var proxySettings = []string{envHTTPSProxy, envAllProxy}

// Setting is one Homebrew setting as brew sees it.
type Setting struct {
	Name string `json:"name"`
	// Value is empty when Homebrew's default applies.
	Value string `json:"value"`
	// Enabled is whether an on/off setting is on.
	Enabled bool `json:"enabled"`
	// InUserFile is whether the user's own brew.env has a line for it.
	InUserFile bool `json:"inUserFile"`
	// LockedBy is the system file that overrides the user's, if one does.
	LockedBy string `json:"lockedBy"`
}

// Settings are the settings mead can change, and the file it saves them in.
type Settings struct {
	Path     string    `json:"path"`
	Settings []Setting `json:"settings"`
}

// envFiles are the brew.env files, in the order brew loads them. Later ones win.
type envFiles struct {
	system, prefix, user string
	getenv               func(string) string
}

func findEnvFiles(ctx context.Context) (envFiles, error) {
	prefix, err := RunBrew(ctx, "--prefix")
	if err != nil {
		return envFiles{}, err
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return envFiles{}, err
	}
	return envFiles{
		system: "/etc/homebrew/brew.env",
		prefix: filepath.Join(strings.TrimSpace(prefix), "etc/homebrew/brew.env"),
		user:   filepath.Join(userConfigDir(home, os.Getenv), "brew.env"),
		getenv: os.Getenv,
	}, nil
}

// userConfigDir follows the same rules as bin/brew.
func userConfigDir(home string, getenv func(string) string) string {
	for _, name := range []string{"XDG_CONFIG_HOME", "HOMEBREW_XDG_CONFIG_HOME"} {
		if dir := getenv(name); dir != "" {
			return filepath.Join(dir, "homebrew")
		}
	}
	return filepath.Join(home, ".homebrew")
}

// GetSettings reads the current Homebrew settings.
func GetSettings(ctx context.Context) (Settings, error) {
	files, err := findEnvFiles(ctx)
	if err != nil {
		return Settings{}, err
	}
	return files.read()
}

// SetSetting saves a setting in the user's brew.env. An empty value turns an
// on/off setting off.
func SetSetting(ctx context.Context, name, value string) error {
	files, err := findEnvFiles(ctx)
	if err != nil {
		return err
	}
	return files.set(name, value)
}

// ResetSetting removes a setting from the user's brew.env.
func ResetSetting(ctx context.Context, name string) error {
	files, err := findEnvFiles(ctx)
	if err != nil {
		return err
	}
	return files.reset(name)
}

func (f envFiles) read() (Settings, error) {
	system, err := readEnvFile(f.system)
	if err != nil {
		return Settings{}, err
	}
	prefix, err := readEnvFile(f.prefix)
	if err != nil {
		return Settings{}, err
	}
	user, err := readEnvFile(f.user)
	if err != nil {
		return Settings{}, err
	}
	systemWins := f.getenv(envSystemPriority) != ""
	if v, ok := envValue(system, envSystemPriority); ok {
		systemWins = v != ""
	}

	out := Settings{Path: f.user}
	for _, name := range settingNames {
		s := Setting{Name: name, Value: f.getenv(name)}
		for _, content := range []string{system, prefix, user} {
			if v, ok := envValue(content, name); ok {
				s.Value = v
			}
		}
		_, s.InUserFile = envValue(user, name)
		if v, ok := envValue(system, name); ok && systemWins {
			s.Value, s.LockedBy = v, f.system
		}
		s.Enabled = settingEnabled(name, s.Value)
		out.Settings = append(out.Settings, s)
	}
	return out, nil
}

func (f envFiles) set(name, value string) error {
	if err := checkSetting(name, value); err != nil {
		return err
	}
	return f.edit(name, func(content string) string { return setEnvLine(content, name, value) })
}

func (f envFiles) reset(name string) error {
	if !slices.Contains(settingNames, name) {
		return fmt.Errorf("mead can't change %q", name)
	}
	return f.edit(name, func(content string) string { return removeEnvLine(content, name) })
}

func (f envFiles) edit(name string, change func(string) string) error {
	current, err := f.read()
	if err != nil {
		return err
	}
	for _, s := range current.Settings {
		if s.Name == name && s.LockedBy != "" {
			return fmt.Errorf("%s is set in %s, which takes priority", name, s.LockedBy)
		}
	}
	content, err := readEnvFile(f.user)
	if err != nil {
		return err
	}
	changed := change(content)
	if changed == content {
		return nil
	}
	return replaceFile(f.user, changed)
}

func checkSetting(name, value string) error {
	if !slices.Contains(settingNames, name) {
		return fmt.Errorf("mead can't change %q", name)
	}
	if slices.Contains(mirrorSettings, name) {
		return checkURL(value, []string{"https"}, "https")
	}
	if slices.Contains(proxySettings, name) {
		return checkURL(value, []string{"http", "https", "socks5", "socks5h"}, "http, https or socks5")
	}
	if name == envCacheDays {
		if days, err := strconv.Atoi(value); err != nil || days < 1 {
			return fmt.Errorf("%q isn't a whole number of days above 0", value)
		}
		return nil
	}
	if value != "" && value != "1" {
		return fmt.Errorf("%q isn't a value for %s", value, name)
	}
	return nil
}

// checkURL accepts a plain URL with one of the schemes and a host. brew.env
// lines are exported as they are, so quotes, spaces and shell characters are
// refused, and so is a query or fragment, which a mirror or proxy doesn't need.
func checkURL(value string, schemes []string, want string) error {
	u, err := url.Parse(value)
	if err != nil || !slices.Contains(schemes, u.Scheme) || u.Hostname() == "" {
		return fmt.Errorf("%q isn't a %s URL", value, want)
	}
	if strings.ContainsAny(value, " \t\r\n\"'`$\\;&|<>()#") || u.RawQuery != "" || u.Fragment != "" {
		return fmt.Errorf("%q has characters a %s URL can't have here", value, want)
	}
	return nil
}

// settingEnabled follows Homebrew's env_config.rb: any value turns
// HOMEBREW_NO_INSTALL_CLEANUP on, even 0, while the others can be switched off
// with words like "false".
func settingEnabled(name, value string) bool {
	if value == "" {
		return false
	}
	if name == envKeepOldVersions {
		return true
	}
	return !slices.Contains([]string{"false", "no", "off", "nil", "0"}, strings.ToLower(value))
}

func readEnvFile(path string) (string, error) {
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	return string(raw), err
}

// envLineValue reads a "NAME=value" line the way bin/brew does: spaces around
// the line are dropped and quotes are kept.
func envLineValue(line, name string) (string, bool) {
	return strings.CutPrefix(strings.Trim(line, " \t"), name+"=")
}

// envValue returns the last value set for name. bin/brew skips a final line
// with no newline, so this does too.
func envValue(content, name string) (value string, ok bool) {
	lines := strings.Split(content, "\n")
	for _, line := range lines[:len(lines)-1] {
		if v, found := envLineValue(line, name); found {
			value, ok = v, true
		}
	}
	return value, ok
}

// setEnvLine puts NAME=value where its first line was, or at the end. Every
// other line stays as it is.
func setEnvLine(content, name, value string) string {
	var out []string
	done := false
	for _, line := range splitLines(content) {
		if _, found := envLineValue(line, name); !found {
			out = append(out, line)
		} else if !done {
			out, done = append(out, name+"="+value), true
		}
	}
	if !done {
		out = append(out, name+"="+value)
	}
	return strings.Join(out, "\n") + "\n"
}

func removeEnvLine(content, name string) string {
	lines := strings.Split(content, "\n")
	return strings.Join(slices.DeleteFunc(lines, func(line string) bool {
		_, found := envLineValue(line, name)
		return found
	}), "\n")
}

func splitLines(content string) []string {
	if content == "" {
		return nil
	}
	return strings.Split(strings.TrimSuffix(content, "\n"), "\n")
}

// replaceFile writes a whole new file and renames it into place, so a crash
// can't leave half of one. A symlink, common for dotfiles, keeps pointing at
// the same file.
func replaceFile(path, content string) error {
	return replaceFileMode(path, content, 0o600, true)
}

// replaceFileMode is replaceFile for a file that always gets mode, or, with
// keepMode, keeps the mode of the file it replaces.
func replaceFileMode(path, content string, mode fs.FileMode, keepMode bool) error {
	if dryrun.Skip("write " + path) {
		return nil
	}
	if target, err := filepath.EvalSymlinks(path); err == nil {
		path = target
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".brew.env-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	// brew.env can hold tokens, so a new one stays private to the user.
	if info, err := os.Stat(path); err == nil && keepMode {
		mode = info.Mode().Perm()
	}
	_, err = tmp.WriteString(content)
	err = errors.Join(err, tmp.Chmod(mode), tmp.Sync(), tmp.Close())
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}
