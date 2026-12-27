package mcpserver

import (
	"bufio"
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Activity is one tool call from an assistant. It keeps what was asked, not
// what mead answered.
type Activity struct {
	Time      string `json:"time"`
	Assistant string `json:"assistant"`
	Tool      string `json:"tool"`
	// Asked is the call's arguments, such as {"name":"wget"}, empty for none.
	Asked string `json:"asked,omitempty"`
	// Outcome is answered, failed or off (the user had turned the tool off).
	Outcome string `json:"outcome"`
}

const (
	Answered  = "answered"
	Failed    = "failed"
	TurnedOff = "off"
)

const (
	// keepActivity is how many calls the log keeps.
	keepActivity = 500
	maxAsked     = 300
)

// ActivityFile is where the log is kept, next to the permissions.
func ActivityFile() string {
	return activityFileFor(PermissionsFile())
}

func activityFileFor(permissions string) string {
	if permissions == "" {
		return ""
	}
	return filepath.Join(filepath.Dir(permissions), "assistant-activity.jsonl")
}

var activityMu sync.Mutex

// askedText is the arguments as short JSON, with the home folder as ~.
func askedText(in any) string {
	raw, err := json.Marshal(in)
	if err != nil || string(raw) == "{}" || string(raw) == "null" {
		return ""
	}
	home, _ := os.UserHomeDir()
	s := tildeHome(string(raw), home)
	if len(s) > maxAsked {
		cut := maxAsked
		for cut > 0 && !utf8.RuneStart(s[cut]) {
			cut-- // not in the middle of a character
		}
		s = s[:cut] + "…"
	}
	return s
}

// RecordActivity adds a call to the log, keeping the newest keepActivity.
func RecordActivity(path string, a Activity) error {
	if path == "" {
		return nil
	}
	line, err := json.Marshal(a)
	if err != nil {
		return err
	}
	activityMu.Lock()
	defer activityMu.Unlock()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	// Several mead processes (the app and one per assistant) write this file,
	// so the whole read, add and replace happens under a lock on a file of its
	// own, and the log is replaced in one step: a reader never sees half of it.
	unlock, err := lockFile(path + ".lock")
	if err != nil {
		return err
	}
	defer unlock()
	old, _ := os.ReadFile(path)
	lines := append(splitLines(old), string(line))
	if len(lines) > keepActivity {
		lines = lines[len(lines)-keepActivity:]
	}
	return writeAtomic(path, []byte(strings.Join(lines, "\n")+"\n"))
}

// writeAtomic writes a file by writing a copy next to it and renaming that
// over it.
func writeAtomic(path string, data []byte) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), filepath.Base(path)+".tmp-*")
	if err != nil {
		return err
	}
	name := tmp.Name()
	_, err = tmp.Write(data)
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Chmod(name, 0o600)
	}
	if err == nil {
		err = os.Rename(name, path)
	}
	if err != nil {
		_ = os.Remove(name)
	}
	return err
}

func splitLines(raw []byte) []string {
	var out []string
	sc := bufio.NewScanner(bytes.NewReader(raw))
	sc.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for sc.Scan() {
		if line := strings.TrimSpace(sc.Text()); line != "" {
			out = append(out, line)
		}
	}
	return out
}

// ReadActivity is the log, newest first. Lines it can't read are skipped.
func ReadActivity(path string) []Activity {
	raw, _ := os.ReadFile(path)
	out := []Activity{}
	for _, line := range splitLines(raw) {
		var a Activity
		if json.Unmarshal([]byte(line), &a) == nil {
			out = append(out, a)
		}
	}
	slices.Reverse(out)
	return out
}

// ClearActivity empties the log.
func ClearActivity(path string) error {
	activityMu.Lock()
	defer activityMu.Unlock()
	if unlock, err := lockFile(path + ".lock"); err == nil {
		defer unlock()
	}
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

// outcome is how a call went.
func outcome(res *mcp.CallToolResult, err error) string {
	if err != nil || (res != nil && res.IsError) {
		return Failed
	}
	return Answered
}

// record logs a call. It never stops the answer.
func (g guard) record(req *mcp.CallToolRequest, tool string, in any, result string) {
	g.b.Record(Activity{
		Time: time.Now().Format(time.RFC3339), Assistant: reportedName(req),
		Tool: tool, Asked: askedText(in), Outcome: result,
	})
}
