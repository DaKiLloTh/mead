// Package menubar starts mead at login for its menu bar item, and removes the
// helper app (mead-mon) that older versions used for it.
//
// It writes a per-user LaunchAgent. Apple's SMAppService wants a signed app, and
// mead's builds aren't. macOS reads the LaunchAgent at the next login, so
// turning it on or off only writes or removes a file: mead is already running.
//
// The menu bar item is on by default. The first time a build that has it starts,
// mead turns it on once, and after that it's whatever the user last chose.
package menubar

import (
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"mead/internal/dryrun"
)

// Label is the LaunchAgent's launchd label, and its plist's file name.
const Label = "app.mead.login"

// oldLabel is the LaunchAgent that started mead-mon, in mead 2.5 and earlier.
const oldLabel = "app.mead.menubar"

// BackgroundFlag starts mead with only its menu bar item.
const BackgroundFlag = "--background"

// Status says whether this build can have the menu bar item, and whether it's on.
type Status struct {
	Available bool `json:"available"`
	Enabled   bool `json:"enabled"`
}

// Agent manages the LaunchAgent for one user.
type Agent struct {
	// launchAgentsDir is ~/Library/LaunchAgents.
	launchAgentsDir string
	// defaultMarker records that the on-by-default step has run, so turning it
	// off sticks. Kept apart from store.json so clearing or importing user data
	// doesn't switch it back on. mead-mon's versions wrote the same file.
	defaultMarker string
	// executable is mead itself, or empty in a build that can't have the item.
	executable string
	uid        int
	// launchctl runs launchctl with the given arguments. A field so tests can
	// record calls instead of touching launchd.
	launchctl func(args ...string) error
}

// NewAgent returns an Agent for the current user. executable is mead's own path
// inside its app bundle, or empty when this build can't have the menu bar item.
func NewAgent(executable string) (*Agent, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	configDir, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	return &Agent{
		launchAgentsDir: filepath.Join(home, "Library", "LaunchAgents"),
		defaultMarker:   filepath.Join(configDir, "mead", "menubar-default-applied"),
		executable:      executable,
		uid:             os.Getuid(),
		launchctl: func(args ...string) error {
			if dryrun.Skip("run launchctl " + strings.Join(args, " ")) {
				return nil
			}
			out, err := exec.Command("/bin/launchctl", args...).CombinedOutput()
			if err != nil {
				return fmt.Errorf("launchctl %v: %v: %s", args, err, bytes.TrimSpace(out))
			}
			return nil
		},
	}, nil
}

func (a *Agent) plistPath(label string) string {
	return filepath.Join(a.launchAgentsDir, label+".plist")
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// Status reports whether this build can have the menu bar item and whether it's on.
func (a *Agent) Status() Status {
	if a.executable == "" {
		return Status{}
	}
	return Status{Available: true, Enabled: exists(a.plistPath(Label))}
}

// SetEnabled turns starting at login on or off. Neither stops mead itself, which
// launchd may have started. Safe to call when nothing changes.
func (a *Agent) SetEnabled(on bool) error {
	if dryrun.Skip("turn the menu bar item at login on or off") {
		return nil
	}
	if a.executable == "" {
		return errors.New("this build of mead can't show a menu bar item")
	}
	if !on {
		return removeIfThere(a.plistPath(Label))
	}
	if err := os.MkdirAll(a.launchAgentsDir, 0o755); err != nil {
		return err
	}
	return os.WriteFile(a.plistPath(Label), Plist(a.executable), 0o644)
}

// Start settles the menu bar item when mead opens. It replaces mead-mon with the
// built-in item, keeping whether it was on, turns the item on the first time,
// and follows mead if the app has moved.
func (a *Agent) Start() error {
	if a.executable == "" {
		return nil // leave everything to the installed mead
	}
	if dryrun.Skip("settle the menu bar item: write its first-run marker, and remove the old mead-mon helper") {
		return nil
	}
	hadHelper := exists(a.plistPath(oldLabel))
	firstRun := !exists(a.defaultMarker)
	if firstRun {
		// Written before turning it on, so a failure isn't retried at every
		// launch and a later "off" sticks.
		if err := os.MkdirAll(filepath.Dir(a.defaultMarker), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(a.defaultMarker, nil, 0o644); err != nil {
			return err
		}
	}
	if hadHelper || firstRun || a.Status().Enabled {
		if err := a.SetEnabled(true); err != nil {
			return err
		}
	}
	if !hadHelper {
		return nil
	}
	// The new item is on by now, so a failure here can't leave neither. Stopping
	// the helper fails when it isn't running, which is fine.
	_ = a.launchctl("bootout", fmt.Sprintf("gui/%d/%s", a.uid, oldLabel))
	return removeIfThere(a.plistPath(oldLabel))
}

func removeIfThere(path string) error {
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}

// Plist is the LaunchAgent property list that starts mead in the background at
// login. ProcessType Interactive keeps macOS from throttling it,
// LimitLoadToSessionType Aqua keeps it to graphical logins, and
// AssociatedBundleIdentifiers shows it as mead in System Settings.
func Plist(executable string) []byte {
	var path bytes.Buffer
	_ = xml.EscapeText(&path, []byte(executable))
	return []byte(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>` + Label + `</string>
	<key>ProgramArguments</key>
	<array>
		<string>` + path.String() + `</string>
		<string>` + BackgroundFlag + `</string>
	</array>
	<key>AssociatedBundleIdentifiers</key>
	<string>com.wails.mead</string>
	<key>RunAtLoad</key>
	<true/>
	<key>ProcessType</key>
	<string>Interactive</string>
	<key>LimitLoadToSessionType</key>
	<string>Aqua</string>
</dict>
</plist>
`)
}
