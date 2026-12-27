package brew

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

const detailedServices = `[
{"name": "redis", "service_name": "sh.brew.redis", "running": false, "loaded": true, "pid": null, "exit_code": 1, "registered": true,
 "status": "error", "command": "/opt/redis-server", "working_dir": "/var", "log_path": "/var/log/redis.log", "error_log_path": "/var/log/redis-error.log"},
{"name": "nginx", "service_name": "homebrew.nginx", "running": true, "pid": 42, "exit_code": null, "registered": false, "log_path": null, "error_log_path": null}
]`

func TestParseServicesDetails(t *testing.T) {
	got, err := parseServices(detailedServices, "darwin")
	if err != nil || len(got) != 2 {
		t.Fatalf("got %+v, %v", got, err)
	}
	redis, nginx := got[0], got[1]
	if redis.ExitCode == nil || *redis.ExitCode != 1 || !redis.Registered || redis.Command != "/opt/redis-server" || redis.WorkingDir != "/var" ||
		redis.LogPath != "/var/log/redis.log" || redis.ErrorLogPath != "/var/log/redis-error.log" {
		t.Errorf("got %+v", redis)
	}
	if nginx.ExitCode != nil || nginx.Registered || nginx.PID != 42 || nginx.LogPath != "" || nginx.JournalUnit != "" {
		t.Errorf("got %+v", nginx)
	}

	onLinux, _ := parseServices(detailedServices, "linux")
	if onLinux[0].JournalUnit != "" || onLinux[1].JournalUnit != "homebrew.nginx" {
		t.Errorf("journal units = %q, %q", onLinux[0].JournalUnit, onLinux[1].JournalUnit)
	}
}

func TestLogFile(t *testing.T) {
	for _, tc := range []struct {
		service  Service
		errorLog bool
		want     string
	}{
		{Service{LogPath: "a", ErrorLogPath: "b"}, false, "a"},
		{Service{LogPath: "a", ErrorLogPath: "b"}, true, "b"},
		{Service{LogPath: "a"}, true, "a"},
		{Service{ErrorLogPath: "b"}, false, "b"},
		{Service{}, true, ""},
	} {
		if got := tc.service.logFile(tc.errorLog); got != tc.want {
			t.Errorf("%+v, %v: got %q, want %q", tc.service, tc.errorLog, got, tc.want)
		}
	}
}

func TestReadLogTail(t *testing.T) {
	path := filepath.Join(t.TempDir(), "redis.log")
	write := func(text string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for name, tc := range map[string]struct {
		text string
		want ServiceLog
	}{
		"short":                {"one\ntwo\n", ServiceLog{Text: "one\ntwo\n"}},
		"starts at whole line": {"first line\nsecond\nthird\n", ServiceLog{Text: "third\n", Truncated: true}},
		"one endless line":     {"0123456789abcdef", ServiceLog{Text: "6789abcdef", Truncated: true}},
		"colours and bytes":    {"\x1b[31mno\x1b[0m\xff", ServiceLog{Text: "no\uFFFD", Truncated: true}},
	} {
		write(tc.text)
		limit := int64(10)
		if name == "colours and bytes" {
			limit = 1000
			tc.want.Truncated = false
		}
		if got, err := readLogTail(path, limit); err != nil || got != tc.want {
			t.Errorf("%s: got %+v, %v, want %+v", name, got, err, tc.want)
		}
	}
	for _, empty := range []string{filepath.Join(t.TempDir(), "missing.log"), os.DevNull, t.TempDir()} {
		if got, err := readLogTail(empty, 10); err != nil || got != (ServiceLog{}) {
			t.Errorf("%s: got %+v, %v", empty, got, err)
		}
	}
	if _, err := readLogTail(filepath.Join(path, "below-a-file"), 10); err == nil {
		t.Error("want an error for an impossible path")
	}
}

// Only the end is read, however big the file is.
func TestReadLogTailOfAHugeFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "huge.log")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	const size = 4 << 30 // sparse, so it takes no space
	if _, err := f.WriteAt([]byte("\nlast line\n"), size); err != nil {
		t.Skip("no sparse files here:", err)
	}
	_ = f.Close()
	got, err := readLogTail(path, maxLogTail)
	if err != nil || got.Text != "last line\n" || !got.Truncated {
		t.Errorf("got %d bytes, %v, %v", len(got.Text), got.Truncated, err)
	}
}

func TestReadServiceLog(t *testing.T) {
	dir := t.TempDir()
	log := filepath.Join(dir, "redis.log")
	if err := os.WriteFile(log, []byte("ready\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	fakeBrewScript(t, `echo '[{"name": "redis", "log_path": "`+log+`"}, {"name": "nginx", "service_name": ""}]'`)
	ctx := context.Background()
	if got, err := ReadServiceLog(ctx, "redis", true); err != nil || got.Text != "ready\n" {
		t.Errorf("got %+v, %v", got, err)
	}
	if got, err := ServiceLogPath(ctx, "redis", false); err != nil || got != log {
		t.Errorf("got %q, %v", got, err)
	}
	for _, name := range []string{"nginx", "missing", "--all"} {
		if _, err := ReadServiceLog(ctx, name, false); err == nil {
			t.Errorf("%s: want an error reading the log", name)
		}
		if _, err := ServiceLogPath(ctx, name, false); err == nil {
			t.Errorf("%s: want an error finding the log", name)
		}
	}
}

func TestReadServiceLogWhenBrewFails(t *testing.T) {
	fakeBrewScript(t, "echo broken >&2; exit 1\n")
	if _, err := ReadServiceLog(context.Background(), "redis", false); err == nil {
		t.Error("want an error")
	}
}

func TestReadJournal(t *testing.T) {
	// The fake stands in for journalctl here, since both go through lookPath.
	fakeBrewScript(t, `case "$*" in *--user-unit=homebrew.nginx*--no-pager*) echo "started" ;; *) echo "no journal" >&2; exit 1 ;; esac`)
	if got, err := readJournal(context.Background(), "homebrew.nginx"); err != nil || got.Text != "started\n" {
		t.Errorf("got %+v, %v", got, err)
	}
	if _, err := readJournal(context.Background(), "other"); err == nil || !strings.Contains(err.Error(), "no journal") {
		t.Errorf("got %v", err)
	}
}

func TestReadJournalWithoutSystemd(t *testing.T) {
	if runtime.GOOS == "linux" {
		t.Skip("journalctl may be installed")
	}
	if _, err := readJournal(context.Background(), "homebrew.nginx"); err == nil {
		t.Error("want an error without journalctl")
	}
}

func TestServiceKillArgs(t *testing.T) {
	got, err := ServiceKillArgs("postgresql@16")
	if err != nil || strings.Join(got, " ") != "services kill postgresql@16" {
		t.Errorf("got %v, %v", got, err)
	}
	for _, bad := range []string{"", "--all", "a b", "../x"} {
		if _, err := ServiceKillArgs(bad); err == nil {
			t.Errorf("%q should be refused", bad)
		}
	}
}

func TestServiceFile(t *testing.T) {
	fakeBrewScript(t, `echo '[{"name": "redis", "file": "/opt/homebrew/opt/redis/sh.brew.redis.plist"}, {"name": "nginx"}]'`)
	ctx := context.Background()
	if got, err := ServiceFile(ctx, "redis"); err != nil || got != "/opt/homebrew/opt/redis/sh.brew.redis.plist" {
		t.Errorf("got %q, %v", got, err)
	}
	for _, name := range []string{"nginx", "missing", "--all"} {
		if _, err := ServiceFile(ctx, name); err == nil {
			t.Errorf("%s: want an error", name)
		}
	}
}
