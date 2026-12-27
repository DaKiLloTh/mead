package brew

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"mead/internal/dryrun"
)

// ServiceEnv is the extra environment a user gave a service. Homebrew reads
// it from <config dir>/services/<formula>.env when it writes the service's
// launchd or systemd definition, so a change applies on the next restart
// (Library/Homebrew/service/environment.rb).
type ServiceEnv struct {
	Path string `json:"path"`
	// Text is the file as it is, comments included.
	Text   string `json:"text"`
	Exists bool   `json:"exists"`
}

var envKeyPattern = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

// serviceNamePattern is a formula's bare name. The file is named after it, so
// it must not be able to point anywhere else.
var serviceNamePattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9@_.+-]*$`)

func serviceEnvPath(configDir, name string) (string, error) {
	if !serviceNamePattern.MatchString(name) || strings.Contains(name, "..") {
		return "", fmt.Errorf("invalid service name: %q", name)
	}
	return filepath.Join(configDir, "services", name+".env"), nil
}

func userServiceEnvPath(name string) (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return serviceEnvPath(userConfigDir(home, os.Getenv), name)
}

// CheckServiceEnv checks the text the way Homebrew reads it: one KEY=value per
// line, blank lines and lines starting with # ignored. It says which line is
// wrong, counting from 1. Homebrew keeps values as they are, quotes included.
func CheckServiceEnv(text string) error {
	for i, line := range strings.Split(text, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, _, found := strings.Cut(line, "=")
		if !found {
			return fmt.Errorf("line %d: %q needs a KEY=value", i+1, line)
		}
		if !envKeyPattern.MatchString(strings.TrimSpace(key)) {
			return fmt.Errorf("line %d: %q isn't a name an environment variable can have", i+1, strings.TrimSpace(key))
		}
	}
	return nil
}

// ReadServiceEnv reads a service's environment file. A service without one has
// empty text.
func ReadServiceEnv(name string) (ServiceEnv, error) {
	path, err := userServiceEnvPath(name)
	if err != nil {
		return ServiceEnv{}, err
	}
	return readServiceEnv(path)
}

func readServiceEnv(path string) (ServiceEnv, error) {
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return ServiceEnv{Path: path}, nil
	}
	if err != nil {
		return ServiceEnv{}, err
	}
	return ServiceEnv{Path: path, Text: string(raw), Exists: true}, nil
}

// WriteServiceEnv saves a service's environment file. Empty text removes it.
func WriteServiceEnv(name, text string) error {
	path, err := userServiceEnvPath(name)
	if err != nil {
		return err
	}
	return writeServiceEnv(path, text)
}

func writeServiceEnv(path, text string) error {
	if err := CheckServiceEnv(text); err != nil {
		return err
	}
	if dryrun.Skip("write " + path) {
		return nil
	}
	if strings.TrimSpace(text) == "" {
		if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	text = strings.ReplaceAll(text, "\r\n", "\n")
	if !strings.HasSuffix(text, "\n") {
		text += "\n"
	}
	// Homebrew skips a file that others can write to, so the mode is always
	// 0600 here, and the file can hold secrets.
	return replaceFileMode(path, text, 0o600, false)
}
