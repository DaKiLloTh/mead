package mcpserver

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"slices"
)

// ReadTools only look. They're on unless the user turns them off, apart from
// PrivateTools.
var ReadTools = []string{
	"list_installed", "list_updates", "search", "package_info", "check_tools",
	"check_vulnerabilities", "verify_packages", "find_broken_packages", "check_casks", "trust_list", "check_mac_outlook", "check_setup", PlanArmMove, "homebrew_health",
	"list_recent_changes", "list_services", "run_doctor",
	"plan_upgrade", "plan_install", ProposeTry, "check_app_signature", "why_installed", "disk_usage", "list_leftovers", "cleanup_suggestions", FindDuplicates,
	"list_collections", "make_brewfile", "check_brewfile", ListSnapshots, DiffSnapshot, "release_notes", JobLog, DescribeMoveBundle, ScanProject,
	UIMap, UIOpenView, UIPoint, HouseRules,
}

// PrivateTools only look, but say more about the user than about Homebrew,
// such as which apps they've had. They're off unless the user turns them on.
//
// job_log is here because job output is program text that can include paths,
// tap names and text written by a package's author.
//
// describe_move_bundle and scan_project are here because they read files the assistant names.
var PrivateTools = []string{"list_leftovers", "cleanup_suggestions", JobLog, DescribeMoveBundle, ScanProject}

// ChangeTools change the Mac. They're off unless the user turns them on.
var ChangeTools = []string{"install", "upgrade", "uninstall", "reinstall", RestartService, InstallVersion, SetNote, SetTags, Snooze, Unsnooze}

// ListSnapshots and DiffSnapshot read the dated snapshots mead keeps of what
// is installed. Restoring one is never an assistant tool: it asks the user.
const (
	ListSnapshots = "list_snapshots"
	DiffSnapshot  = "diff_snapshot"
)

// FindDuplicates is the read tool that lists what is installed twice.
const FindDuplicates = "find_duplicates"

// JobLog is the read tool that needs the running app, because only it has
// seen the jobs.
const JobLog = "job_log"

// DescribeMoveBundle reads a "move to a new Mac" bundle file and says what is
// in it. It never opens anything but a valid bundle.
const DescribeMoveBundle = "describe_move_bundle"

// These change mead's own data, not Homebrew. Notes and tags don't need
// approval. Snoozing does, because it hides an update.
const (
	SetNote  = "set_note"
	SetTags  = "set_tags"
	Snooze   = "snooze"
	Unsnooze = "unsnooze"
)

// DataTools are the change tools that change mead's own data.
var DataTools = []string{SetNote, SetTags, Snooze, Unsnooze}

// InstallVersion builds an older version of a formula, as name@version.
const InstallVersion = "install_version"

// RestartService is the one change tool that takes a service.
const RestartService = "restart_service"

// Permissions is what the user lets assistants do, from Settings. Only mead's
// Settings writes the file, and the server reads it for every call, so
// turning something off takes effect at once.
type Permissions struct {
	// Enabled is the master switch. Off, mead answers nothing.
	Enabled bool `json:"enabled"`
	// Tools turns each tool on or off. A tool that isn't listed gets its
	// default: read tools on, change tools off.
	Tools map[string]bool `json:"tools"`
	// ShareNotes lets assistants read the user's notes, tags and favorites.
	ShareNotes bool `json:"shareNotes"`
	// OtherTaps lets assistants name a package from a tap, such as
	// someone/tools/thing. Homebrew adds a tap it doesn't have yet, so this
	// is off by default.
	OtherTaps bool `json:"otherTaps"`
	// Version is the permissions layout the file was saved with. Version 2
	// made job_log opt-in, so a switch saved before then (which Settings
	// wrote for every tool whether or not the user touched it) is dropped.
	Version int `json:"version,omitempty"`
}

// permissionsVersion is the current layout.
const permissionsVersion = 2

// DefaultPermissions is what a new install allows: looking, not changing.
func DefaultPermissions() Permissions {
	return Permissions{Enabled: true, ShareNotes: true, Tools: map[string]bool{}}
}

// Allows reports whether an assistant may use a tool.
func (p Permissions) Allows(tool string) bool {
	if !p.Enabled {
		return false
	}
	if on, ok := p.Tools[tool]; ok {
		return on
	}
	return !slices.Contains(ChangeTools, tool) && !slices.Contains(PrivateTools, tool)
}

// WithDefaults lists every tool's switch, so Settings shows what's allowed
// without knowing the defaults.
func (p Permissions) WithDefaults() Permissions {
	tools := map[string]bool{}
	for _, tool := range slices.Concat(ReadTools, ChangeTools) {
		on := p.Allows(tool)
		if set, ok := p.Tools[tool]; ok {
			on = set
		} else if !p.Enabled {
			on = Permissions{Enabled: true}.Allows(tool)
		}
		tools[tool] = on
	}
	p.Tools = tools
	return p
}

// PermissionsFile is where they're kept, next to mead's other data.
func PermissionsFile() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "mead", "assistants.json")
}

// LoadPermissions reads the file. A missing one gives the defaults. One that
// can't be read allows nothing, so a damaged file never opens anything up.
func LoadPermissions(path string) Permissions {
	p := DefaultPermissions()
	raw, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return p
	}
	var legacy struct {
		AllowChanges *bool `json:"allowChanges"`
	}
	if err != nil || json.Unmarshal(raw, &p) != nil || json.Unmarshal(raw, &legacy) != nil {
		return Permissions{Tools: map[string]bool{}}
	}
	if p.Tools == nil {
		p.Tools = map[string]bool{}
	}
	if p.Version < 2 {
		delete(p.Tools, JobLog)
	}
	p.Version = permissionsVersion
	// 2.7.0 had one switch for all the changes there were then. It doesn't
	// allow any added since.
	if legacy.AllowChanges != nil {
		for _, tool := range []string{"install", "upgrade", "uninstall"} {
			if _, set := p.Tools[tool]; !set {
				p.Tools[tool] = *legacy.AllowChanges
			}
		}
	}
	return p
}

// SavePermissions writes the file, readable only by the user.
func SavePermissions(path string, p Permissions) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	p.Version = permissionsVersion
	raw, err := json.MarshalIndent(p, "", "  ")
	if err != nil {
		return err
	}
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		return err
	}
	// WriteFile keeps an existing file's mode.
	return os.Chmod(path, 0o600)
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
