package assistant

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Why a check failed. The UI says each in the user's language.
const (
	ReasonNotFound      = "notfound"
	ReasonNotExecutable = "notexecutable"
	ReasonNotACP        = "notacp"
	ReasonSignIn        = "signin"
	ReasonTimeout       = "timeout"
	ReasonFailed        = "failed"
)

// checkTimeout is how long a check waits for the agent to answer, a variable
// for tests.
var checkTimeout = 15 * time.Second

// CheckResult is what a check found.
type CheckResult struct {
	OK bool `json:"ok"`
	// Reason is blank when OK, or when the agent needs signing in to and
	// otherwise works (then OK is true and Reason is ReasonSignIn).
	Reason string `json:"reason"`
	// Name is what the agent calls itself, when it said.
	Name string `json:"name"`
	// Detail is the last thing the program wrote to its error output, or the
	// error it answered with. Plain text for the user.
	Detail string `json:"detail"`
}

// ResolveCustom fills in the program's full path when it can be found. A name
// without a slash is looked up in dirs. If it can't be found the command is
// kept as typed, so the list shows it and starting it says why it fails.
func ResolveCustom(a Agent, dirs []string) Agent {
	a.Source = SourceCustom
	if p, err := resolveCommand(a.Path, dirs); err == nil {
		a.Path = p
	}
	return a
}

// resolveCommand turns what the user typed into a program path, or says why
// it isn't one: ReasonNotFound or ReasonNotExecutable.
func resolveCommand(command string, dirs []string) (string, error) {
	command = strings.TrimSpace(command)
	if command == "" {
		return "", errors.New(ReasonNotFound)
	}
	if strings.HasPrefix(command, "~/") {
		if home, err := os.UserHomeDir(); err == nil {
			command = filepath.Join(home, command[2:])
		}
	}
	candidates := []string{command}
	if !strings.Contains(command, "/") {
		candidates = nil
		for _, d := range dirs {
			candidates = append(candidates, filepath.Join(d, command))
		}
	}
	var sawFile bool
	for _, c := range candidates {
		info, err := os.Stat(c)
		if err != nil {
			continue
		}
		if info.Mode().IsRegular() && info.Mode().Perm()&0o111 != 0 {
			return c, nil
		}
		sawFile = true
	}
	if sawFile {
		return "", errors.New(ReasonNotExecutable)
	}
	return "", errors.New(ReasonNotFound)
}

// Check starts the agent, does the ACP handshake and opens a session with
// no tools, then stops it and everything it started. It tells the user in
// plain words whether it works. Nothing is sent to the agent but the
// handshake.
func Check(ctx context.Context, a Agent, dirs []string, version string) CheckResult {
	path, err := resolveCommand(a.Path, dirs)
	if err != nil {
		return CheckResult{Reason: err.Error()}
	}
	a.Path = path
	if a.Name == "" {
		a.Name = filepath.Base(path)
	}
	cwd, err := os.MkdirTemp("", "mead-check")
	if err != nil {
		return CheckResult{Reason: ReasonFailed, Detail: err.Error()}
	}
	defer os.RemoveAll(cwd)
	refuse := func(*proc, string, json.RawMessage) (any, *rpcError) {
		return nil, &rpcError{Code: codeMethodNotFound, Message: "not supported"}
	}
	p, err := startProc(a, dirs, cwd, refuse, nil)
	if err != nil {
		// The file is there and looks runnable, but the system wouldn't run it.
		return CheckResult{Reason: ReasonNotExecutable, Detail: strings.TrimPrefix(err.Error(), "couldn't start "+a.Name+": ")}
	}
	defer func() {
		killProc(p)
		<-p.exited
	}()
	hctx, cancel := context.WithTimeout(ctx, checkTimeout)
	defer cancel()
	// fail names the reason and adds the program's last words.
	fail := func(reason string, err error) CheckResult {
		r := CheckResult{Reason: reason}
		// A program that quit may still be writing its last words: its
		// error output is copied until it exits, so give it a moment.
		if reason != ReasonTimeout {
			select {
			case <-p.exited:
			case <-time.After(time.Second):
			}
		}
		if s := p.stderr.String(); s != "" {
			r.Detail = lastLine(s)
		} else if err != nil && !errors.Is(err, errClosed) && !errors.Is(err, context.DeadlineExceeded) && !errors.Is(err, context.Canceled) {
			r.Detail = err.Error()
		}
		return r
	}
	var init struct {
		ProtocolVersion json.RawMessage `json:"protocolVersion"`
		AgentInfo       struct {
			Name  string `json:"name"`
			Title string `json:"title"`
		} `json:"agentInfo"`
	}
	err = p.rpc.call(hctx, "initialize", initializeParams(version), &init)
	if err != nil {
		if hctx.Err() != nil {
			return fail(ReasonTimeout, nil)
		}
		return fail(ReasonNotACP, err)
	}
	// ACP's version is a number. An MCP server, which also answers
	// "initialize", sends a date.
	var n float64
	if json.Unmarshal(init.ProtocolVersion, &n) != nil {
		return fail(ReasonNotACP, nil)
	}
	name := init.AgentInfo.Title
	if name == "" {
		name = init.AgentInfo.Name
	}
	var sess struct {
		SessionID string `json:"sessionId"`
	}
	err = p.rpc.call(hctx, "session/new", map[string]any{"cwd": cwd, "mcpServers": []any{}}, &sess)
	var re *rpcError
	switch {
	case err == nil:
	case errors.As(err, &re) && re.Code == codeRefused:
		return CheckResult{OK: true, Reason: ReasonSignIn, Name: name}
	case hctx.Err() != nil:
		return fail(ReasonTimeout, nil)
	case errors.Is(err, errClosed):
		return fail(ReasonFailed, nil)
	}
	// Any other answer from session/new still means it speaks ACP.
	return CheckResult{OK: true, Name: name}
}
