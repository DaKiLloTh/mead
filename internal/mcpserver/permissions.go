package mcpserver

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
)

// Permissions is the assistants file. Only mead's Settings writes it, and the
// server reads it for each change, so switching it off takes effect at once.
type Permissions struct {
	AllowChanges bool `json:"allowChanges"`
}

// PermissionsFile is where it's kept, next to mead's other data.
func PermissionsFile() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "mead", "assistants.json")
}

// LoadPermissions reads the file. A missing or unreadable one allows nothing.
func LoadPermissions(path string) Permissions {
	var p Permissions
	if raw, err := os.ReadFile(path); err == nil {
		_ = json.Unmarshal(raw, &p)
	}
	return p
}

// SavePermissions writes the file.
func SavePermissions(path string, p Permissions) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	raw, err := json.Marshal(p)
	if err != nil {
		return err
	}
	return os.WriteFile(path, raw, 0o644)
}

// AppVersion is the version of the mead.app this is running from, or "dev".
func AppVersion() string {
	exe, err := os.Executable()
	if err != nil {
		return "dev"
	}
	return versionFromPlist(filepath.Join(filepath.Dir(exe), "..", "Info.plist"))
}

var plistVersion = regexp.MustCompile(`<key>CFBundleShortVersionString</key>\s*<string>([^<]+)</string>`)

func versionFromPlist(path string) string {
	raw, err := os.ReadFile(path)
	if m := plistVersion.FindSubmatch(raw); err == nil && m != nil {
		return string(m[1])
	}
	return "dev"
}
