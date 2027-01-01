package mcpserver

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// shortDir is a temp folder with a short path: socket paths are limited to
// about 100 characters.
func shortDir(t *testing.T) string {
	dir, err := os.MkdirTemp("/tmp", "mead")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	return dir
}

func serve(t *testing.T, path string, trusted func(string) bool, handle func(context.Context, ChangeRequest) ChangeResult) {
	t.Helper()
	l, err := Listen(path)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	go Serve(ctx, l, trusted, handle)
}

func TestBridge(t *testing.T) {
	path := filepath.Join(shortDir(t), "run", "a.sock")
	// A channel, because on Linux the second Listen below, which only looks
	// for a listener, is checked too, after peer has been read.
	peers := make(chan string, 2)
	serve(t, path, func(exe string) bool { peers <- exe; return true }, func(_ context.Context, r ChangeRequest) ChangeResult {
		return ChangeResult{Done: true, Message: r.Action + " " + r.Name + " for " + r.Client}
	})
	res, err := SendChange(context.Background(), path, ChangeRequest{Action: "install", Name: "jq", Client: "Claude"})
	if err != nil || !res.Done || res.Message != "install jq for Claude" {
		t.Errorf("SendChange = %+v, %v", res, err)
	}
	// The kernel says who connected: this test program.
	self, _ := os.Executable()
	if peer := <-peers; filepath.Base(peer) != filepath.Base(self) {
		t.Errorf("peer = %q, want this program %q", peer, self)
	}
	if info, _ := os.Stat(filepath.Dir(path)); info.Mode().Perm() != 0o700 {
		t.Errorf("folder mode = %v", info.Mode().Perm())
	}
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Errorf("socket mode = %v", info.Mode().Perm())
	}
	if _, err := Listen(path); err == nil || !strings.Contains(err.Error(), "already") {
		t.Errorf("a second Listen = %v", err)
	}
}

func TestBridgeRefusesOtherPrograms(t *testing.T) {
	path := filepath.Join(shortDir(t), "a.sock")
	handled := false
	serve(t, path, func(string) bool { return false }, func(context.Context, ChangeRequest) ChangeResult {
		handled = true
		return ChangeResult{Done: true}
	})
	res, err := SendChange(context.Background(), path, ChangeRequest{Action: "install", Name: "jq"})
	if err != nil || res.Done || !strings.Contains(res.Message, "only takes requests from its own") || handled {
		t.Errorf("untrusted = %+v, %v, handled %v", res, err, handled)
	}
}

func TestBridgeBadRequest(t *testing.T) {
	path := filepath.Join(shortDir(t), "a.sock")
	serve(t, path, func(string) bool { return true }, func(context.Context, ChangeRequest) ChangeResult { return ChangeResult{Done: true} })
	conn, err := net.Dial("unix", path)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_, _ = conn.Write([]byte("{nope\n"))
	var res ChangeResult
	if err := json.NewDecoder(conn).Decode(&res); err != nil || res.Done || !strings.Contains(res.Message, "couldn't read") {
		t.Errorf("bad request = %+v, %v", res, err)
	}
}

func TestBridgeReplacesAStaleSocket(t *testing.T) {
	path := filepath.Join(shortDir(t), "a.sock")
	_ = os.WriteFile(path, nil, 0o600)
	serve(t, path, func(string) bool { return true }, func(context.Context, ChangeRequest) ChangeResult { return ChangeResult{Done: true} })
	if res, err := SendChange(context.Background(), path, ChangeRequest{}); err != nil || !res.Done {
		t.Errorf("after a stale socket = %+v, %v", res, err)
	}
}

func TestSendChangeWhenMeadIsClosed(t *testing.T) {
	_, err := SendChange(context.Background(), filepath.Join(shortDir(t), "none.sock"), ChangeRequest{})
	if !errors.Is(err, errNotRunning) {
		t.Errorf("err = %v", err)
	}
	if !strings.HasSuffix(SocketPath(), filepath.Join("mead", "run", "assistants.sock")) {
		t.Errorf("SocketPath = %q", SocketPath())
	}
}

func TestSendChangeGivesUpWhenCancelled(t *testing.T) {
	path := filepath.Join(shortDir(t), "a.sock")
	serve(t, path, func(string) bool { return true }, func(ctx context.Context, _ ChangeRequest) ChangeResult {
		time.Sleep(2 * time.Second) // the person hasn't answered yet
		return ChangeResult{Done: true}
	})
	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	if _, err := SendChange(ctx, path, ChangeRequest{}); err == nil {
		t.Error("a cancelled request still got an answer")
	}
}

func TestRealChangeStartsMead(t *testing.T) {
	home := shortDir(t)
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", "")
	launched := 0
	r := &Real{Launch: func() error {
		launched++
		go func() {
			time.Sleep(300 * time.Millisecond) // mead takes a moment to open
			l, err := Listen(SocketPath())
			if err != nil {
				t.Error(err)
				return
			}
			ctx, cancel := context.WithCancel(context.Background())
			t.Cleanup(cancel)
			Serve(ctx, l, func(string) bool { return true }, func(_ context.Context, r ChangeRequest) ChangeResult {
				return ChangeResult{Done: true, Message: r.Client}
			})
		}()
		return nil
	}}
	res, err := r.Change(context.Background(), ChangeRequest{Action: "install", Name: "jq", Client: "claude-code"})
	if err != nil || !res.Done || launched != 1 || !strings.Contains(res.Message, "claude-code") {
		t.Errorf("Change = %+v, %v, launched %d", res, err, launched)
	}
	// Running now, so no second launch.
	if _, err := r.Change(context.Background(), ChangeRequest{Action: "install", Name: "jq"}); err != nil || launched != 1 {
		t.Errorf("second Change: %v, launched %d", err, launched)
	}
}

func TestRealChangeWhenMeadCantStart(t *testing.T) {
	t.Setenv("HOME", shortDir(t))
	t.Setenv("XDG_CONFIG_HOME", "")
	r := &Real{Launch: func() error { return errors.New("no app") }}
	if _, err := r.Change(context.Background(), ChangeRequest{}); err == nil || !strings.Contains(err.Error(), "open mead") {
		t.Errorf("err = %v", err)
	}
	if err := launchMead(); err == nil {
		t.Error("a test program isn't inside mead.app, so launching should fail")
	}
}

func TestBridgeCarriesAList(t *testing.T) {
	path := filepath.Join(shortDir(t), "run", "a.sock")
	var got []PackageRef
	serve(t, path, func(string) bool { return true }, func(_ context.Context, r ChangeRequest) ChangeResult {
		got = r.List()
		return ChangeResult{Done: true}
	})
	want := []PackageRef{{Name: "node"}, {Name: "docker-desktop", Cask: true}}
	if _, err := SendChange(context.Background(), path, ChangeRequest{Action: "install", Packages: want}); err != nil || !slices.Equal(got, want) {
		t.Errorf("the app got %+v, %v", got, err)
	}
}

// A refusal can arrive before the request is sent. The reason still has to
// reach the assistant.
func TestSendChangeReadsAnEarlyRefusal(t *testing.T) {
	path := filepath.Join(shortDir(t), "a.sock")
	l, err := net.Listen("unix", path)
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	go func() {
		for {
			conn, err := l.Accept()
			if err != nil {
				return
			}
			_, _ = conn.Write([]byte(`{"done":false,"message":"refused"}` + "\n"))
			conn.Close()
		}
	}()
	// Big enough that sending it can't finish before the other end hangs up.
	req := ChangeRequest{Action: "install", Name: strings.Repeat("x", 4<<20)}
	for range 20 {
		if res, err := SendChange(context.Background(), path, req); err != nil || res.Message != "refused" {
			t.Fatalf("got %+v, %v", res, err)
		}
	}
}
