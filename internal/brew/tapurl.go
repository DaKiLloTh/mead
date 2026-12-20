package brew

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// Reasons CheckTapURL refuses an address. Neither repeats the address, which
// may hold a password.
var (
	ErrTapURLInvalid  = errors.New("use an https, http or ssh address, such as https://gitlab.com/team/homebrew-tap.git")
	ErrTapURLPassword = errors.New("leave the password or token out of the address: git uses the credentials saved on this computer")
)

var (
	// git's short form for ssh, user@host:path. A path can't start with
	// another colon, which would make it a "transport::address".
	scpAddress = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9_.-]*@[A-Za-z0-9][A-Za-z0-9.-]*:[^:]`)
	tapURLHost = regexp.MustCompile(`^(?:[A-Za-z0-9][A-Za-z0-9.-]*|[0-9A-Fa-f:]+)$`)
	tapURLUser = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9_.-]*$`)
	notInURL   = regexp.MustCompile(`[\s\x00-\x1f\x7f\\]`)
)

// CheckTapURL reports whether an address is safe to hand to git. Git accepts
// far more than this, including options and an "ext::" transport that runs a
// command, so only the plain https, http and ssh forms are let through.
func CheckTapURL(address string) error {
	if notInURL.MatchString(address) {
		return ErrTapURLInvalid
	}
	if !strings.Contains(address, "://") {
		if scpAddress.MatchString(address) {
			return nil
		}
		return ErrTapURLInvalid
	}
	u, err := url.Parse(address)
	if err != nil || !slices.Contains([]string{"https", "http", "ssh"}, u.Scheme) || !tapURLHost.MatchString(u.Hostname()) {
		return ErrTapURLInvalid
	}
	if u.User != nil {
		_, password := u.User.Password()
		// Over http a user name on its own is usually an access token.
		if password || u.Scheme != "ssh" {
			return ErrTapURLPassword
		}
		if !tapURLUser.MatchString(u.User.Username()) {
			return ErrTapURLInvalid
		}
	}
	if strings.Trim(u.Path, "/") == "" || u.RawQuery != "" || u.ForceQuery || strings.Contains(address, "#") {
		return ErrTapURLInvalid
	}
	return nil
}

// TapAddArgs adds a tap from an address, or with change set, moves a tap
// that's already added to it.
func TapAddArgs(name, address string, change bool) ([]string, error) {
	if err := ValidName(name); err != nil {
		return nil, err
	}
	if err := CheckTapURL(address); err != nil {
		return nil, err
	}
	if change {
		return []string{"tap", "--custom-remote", name, address}, nil
	}
	return []string{"tap", name, address}, nil
}

// TapURLEnv is the environment for adding a tap from an address, with a
// function that cleans up once the command has finished. Homebrew already
// stops git asking for a password, but not ssh, which would wait for an answer
// mead can't give. Homebrew drops GIT_SSH_COMMAND, so ssh is told through its
// config file instead, ahead of the user's own settings.
func TapURLEnv() ([]string, func(), error) {
	f, err := os.CreateTemp("", "mead-ssh-*")
	if err != nil {
		return nil, nil, err
	}
	cleanup := func() { _ = os.Remove(f.Name()) }
	_, err = f.WriteString(batchSSHConfig(os.Getenv("HOMEBREW_SSH_CONFIG_PATH")))
	if err = errors.Join(err, f.Close()); err != nil {
		cleanup()
		return nil, nil, err
	}
	return append(Env(), "HOMEBREW_SSH_CONFIG_PATH="+filepath.ToSlash(f.Name())), cleanup, nil
}

// batchSSHConfig makes ssh fail when it would have to ask something, and
// otherwise behave as it normally does. own is the config file the user has
// set for Homebrew, or "".
func batchSSHConfig(own string) string {
	config := "BatchMode yes\nConnectTimeout 15\n"
	if own != "" {
		return config + fmt.Sprintf("Include \"%s\"\n", own)
	}
	return config + "Include \"~/.ssh/config\"\nInclude \"/etc/ssh/ssh_config\"\n"
}
