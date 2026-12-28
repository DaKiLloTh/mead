package mcpserver

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// The MCP server never changes anything itself. It asks the running mead app,
// over a socket only this user can open, and mead asks the person to approve
// with Touch ID or their password before it does anything.

// ChangeRequest is what an assistant asked for.
type ChangeRequest struct {
	Action string `json:"action"`
	Name   string `json:"name"`
	Cask   bool   `json:"cask"`
	// Packages is a list to change with one approval, in place of Name and Cask.
	Packages []PackageRef `json:"packages,omitempty"`
	// Client is who asked, for the approval prompt and History.
	Client string `json:"client"`
	// Note, Tags and Days are for set_note, set_tags and snooze.
	Note string   `json:"note,omitempty"`
	Tags []string `json:"tags,omitempty"`
	Days int      `json:"days,omitempty"`
	// Count is for job_log: how many recent jobs.
	Count int `json:"count,omitempty"`
	// FailedOnly is for job_log: look through every kept job and return the
	// failed ones, up to Count.
	FailedOnly bool `json:"failedOnly,omitempty"`
	// Version is for install_version.
	Version string `json:"version,omitempty"`
	// Options are brew options for install, from InstallOptions only.
	Options []string `json:"options,omitempty"`
}

// InstallOptions are the only brew options an assistant may add to an
// install. Both run build scripts on the Mac, so the prompt names them.
var InstallOptions = []string{"build_from_source", "head"}

// CheckOptions refuses options an assistant may not use, and options on
// anything but install. The MCP server checks it before asking mead, and
// mead checks it again.
func CheckOptions(req ChangeRequest) error {
	if len(req.Options) == 0 {
		return nil
	}
	if req.Action != "install" {
		return errors.New("options only apply to install")
	}
	seen := map[string]bool{}
	for _, o := range req.Options {
		if !slices.Contains(InstallOptions, o) {
			return fmt.Errorf("unknown option %q: use %s", o, strings.Join(InstallOptions, " or "))
		}
		if seen[o] {
			return fmt.Errorf("give %s once", o)
		}
		seen[o] = true
	}
	return nil
}

// PackageRef names a formula or cask.
type PackageRef struct {
	Name string `json:"name" jsonschema:"the formula or cask name, such as wget or firefox"`
	Cask bool   `json:"cask,omitempty" jsonschema:"true for a cask (an app), false for a formula"`
	// Tap is where mead found it, filled in by mead, never by the assistant.
	Tap string `json:"-"`
}

// Download fetches a cask's app into Homebrew's cache so check_app_signature
// can check it. It's allowed with that tool, and approved like a change.
const Download = "download"

// MaxPackages is how many packages one approval covers, so the prompt can name
// every one.
const MaxPackages = 10

// List is every package in the request, without repeats.
func (r ChangeRequest) List() []PackageRef {
	all := r.Packages
	if len(all) == 0 {
		all = []PackageRef{{Name: r.Name, Cask: r.Cask}}
	}
	out := []PackageRef{}
	for _, p := range all {
		if !slices.Contains(out, p) {
			out = append(out, p)
		}
	}
	return out
}

// ChangeResult is mead's answer.
type ChangeResult struct {
	Done    bool   `json:"done"`
	Message string `json:"message"`
	// Jobs answers a JobLog request.
	Jobs []JobRecord `json:"jobs,omitempty"`
}

// SocketPath is the socket, in a folder only this user can open.
func SocketPath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "mead", "run", "assistants.sock")
}

// Listen opens the socket for the app. The folder is made private (0700) so
// no other user can reach the socket, and an old socket left by a crash is
// replaced.
func Listen(path string) (*net.UnixListener, error) {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	if err := os.Chmod(dir, 0o700); err != nil {
		return nil, err
	}
	if conn, err := net.Dial("unix", path); err == nil {
		conn.Close()
		return nil, errors.New("another copy of mead is already answering assistants")
	}
	_ = os.Remove(path)
	l, err := net.ListenUnix("unix", &net.UnixAddr{Name: path, Net: "unix"})
	if err != nil {
		return nil, err
	}
	l.SetUnlinkOnClose(true)
	if err := os.Chmod(path, 0o600); err != nil {
		l.Close()
		return nil, err
	}
	return l, nil
}

// Serve answers requests until ctx ends. trusted checks the program on the
// other end before anything it sends is read.
func Serve(ctx context.Context, l *net.UnixListener, trusted func(exe string) bool, handle func(context.Context, ChangeRequest) ChangeResult) {
	go func() {
		<-ctx.Done()
		l.Close()
	}()
	for {
		conn, err := l.AcceptUnix()
		if err != nil {
			return
		}
		go serveOne(ctx, conn, trusted, handle)
	}
}

func serveOne(ctx context.Context, conn *net.UnixConn, trusted func(string) bool, handle func(context.Context, ChangeRequest) ChangeResult) {
	defer conn.Close()
	reply := func(r ChangeResult) { _ = json.NewEncoder(conn).Encode(r) }
	exe, err := peerExecutable(conn)
	if err != nil || !trusted(exe) {
		reply(ChangeResult{Message: "mead only takes requests from its own MCP server"})
		return
	}
	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	line, err := bufio.NewReader(conn).ReadBytes('\n')
	if err != nil {
		return
	}
	_ = conn.SetReadDeadline(time.Time{})
	var req ChangeRequest
	if err := json.Unmarshal(line, &req); err != nil {
		reply(ChangeResult{Message: "mead couldn't read that request"})
		return
	}
	reply(handle(ctx, req))
}

// errNotRunning means nothing is listening, so mead isn't open.
var errNotRunning = errors.New("mead isn't running")

// SendChange asks the running app and waits for its answer, which includes
// the time the person takes to approve.
func SendChange(ctx context.Context, path string, req ChangeRequest) (ChangeResult, error) {
	var d net.Dialer
	conn, err := d.DialContext(ctx, "unix", path)
	if err != nil {
		return ChangeResult{}, fmt.Errorf("%w: %v", errNotRunning, err)
	}
	defer conn.Close()
	go func() {
		<-ctx.Done()
		conn.Close()
	}()
	// mead can refuse and hang up before this is sent, so read its answer even
	// if sending fails.
	sendErr := json.NewEncoder(conn).Encode(req)
	var res ChangeResult
	if err := json.NewDecoder(conn).Decode(&res); err != nil {
		if sendErr != nil {
			err = sendErr
		}
		return ChangeResult{}, fmt.Errorf("mead didn't answer: %w", err)
	}
	return res, nil
}
