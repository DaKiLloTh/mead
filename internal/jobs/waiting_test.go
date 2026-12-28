package jobs

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// TestMain lets the test binary stand in for the processes a job waits on:
// started through a link named hdiutil, sudo or curl it just sleeps.
func TestMain(m *testing.M) {
	switch filepath.Base(os.Args[0]) {
	case "hdiutil", "sudo", "curl":
		secs := 120
		if len(os.Args) > 1 {
			secs, _ = strconv.Atoi(os.Args[1])
		}
		time.Sleep(time.Duration(secs) * time.Second)
		return
	}
	os.Exit(m.Run())
}

func TestParseProcs(t *testing.T) {
	out := "    1     0 /sbin/launchd\n  412     1 /Applications/Some App/Contents/MacOS/Some App\n  500   412 /usr/bin/hdiutil\n 1001   100 hdiutil\nbad line\n"
	got := parseProcs(out)
	want := []procInfo{{1, 0, "launchd"}, {412, 1, "Some App"}, {500, 412, "hdiutil"}, {1001, 100, "hdiutil"}}
	if !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestWaitingOn(t *testing.T) {
	tree := func(names ...string) []procInfo {
		procs := []procInfo{{pid: 10, ppid: 1, name: "ruby"}}
		parent := 10
		for i, n := range names {
			procs = append(procs, procInfo{pid: 20 + i, ppid: parent, name: n})
			parent = 20 + i
		}
		return procs
	}
	const q, s = 15 * time.Second, 60 * time.Second
	tests := []struct {
		name  string
		procs []procInfo
		quiet time.Duration
		want  string
	}{
		{"hdiutil child, quiet", tree("ruby", "hdiutil"), 20 * time.Second, WaitDiskImage},
		{"diskutil child, quiet", tree("diskutil"), 20 * time.Second, WaitDiskImage},
		{"DiskImages helper, quiet", tree("diskimages-helper"), 20 * time.Second, WaitDiskImage},
		{"disk image for over a minute", tree("hdiutil"), 61 * time.Second, WaitDiskImageStuck},
		{"disk image but still printing", tree("hdiutil"), 5 * time.Second, ""},
		{"quiet download with curl", tree("curl"), 5 * time.Minute, ""},
		{"quiet build with make", tree("make", "clang"), 5 * time.Minute, ""},
		{"sudo asking for a password", tree("sudo"), 20 * time.Second, WaitPassword},
		{"sudo running a command", tree("sudo", "installer"), 5 * time.Minute, ""},
		{"hdiutil of another job", []procInfo{{10, 1, "ruby"}, {30, 2, "hdiutil"}}, 20 * time.Second, ""},
	}
	for _, tt := range tests {
		if got := waitingOn(tt.procs, 10, tt.quiet, q, s); got != tt.want {
			t.Errorf("%s: got %q, want %q", tt.name, got, tt.want)
		}
	}
}

func TestReadProcsSeesOwnChildren(t *testing.T) {
	procs, err := readProcs(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	var me, parent bool
	for _, p := range procs {
		if p.pid == os.Getpid() {
			me = true
		}
		if p.pid == os.Getppid() {
			parent = true
		}
	}
	if !me || !parent {
		t.Fatalf("own process missing from ps output (me=%v parent=%v)", me, parent)
	}
}

// waitRecorder records every event, including job:waiting.
type waitRecorder struct {
	recorder
	log     *Log
	wmu     sync.Mutex
	waiting []string
}

func (r *waitRecorder) emit(name string, data ...any) {
	r.log.Record(name, data...)
	if w, ok := data[0].(WaitingEvent); ok {
		r.wmu.Lock()
		r.waiting = append(r.waiting, w.Reason)
		r.wmu.Unlock()
		return
	}
	r.recorder.emit(name, data...)
}

func (r *waitRecorder) reasons() []string {
	r.wmu.Lock()
	defer r.wmu.Unlock()
	return slices.Clone(r.waiting)
}

// fakeBrewDir makes a brew that prints the lines a cask upgrade stops at, then
// starts a child named childName (a link to the test binary) and goes quiet. Giving it a
// file named childName means nothing real is called: diskutil and hdiutil hang
// when macOS's disk service does, so mead only reads the process list.
func fakeBrewDir(t *testing.T, childName, then string) string {
	t.Helper()
	dir := t.TempDir()
	t.Cleanup(func() {
		if t.Failed() {
			out, _ := exec.Command("ps", "-A", "-o", "pid,ppid,comm,args").CombinedOutput()
			var ours []string
			for _, l := range strings.Split(string(out), "\n") {
				if strings.Contains(l, dir) || strings.Contains(l, "hdiutil") || strings.Contains(l, "sudo") {
					ours = append(ours, l)
				}
			}
			trace, _ := os.ReadFile(filepath.Join(dir, "trace"))
			t.Logf("processes of this test:\n%s\nbrew's stderr:\n%s", strings.Join(ours, "\n"), trace)
		}
	})
	child := filepath.Join(dir, childName)
	// A link to this test binary, which sleeps when started under a fake name
	// (see TestMain). Linking sleep would not do: macOS kills a copy of a system
	// binary, and Ubuntu's sleep refuses to run under another name.
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(self, child); err != nil {
		t.Fatal(err)
	}
	script := `#!/bin/sh
exec 2>` + dir + `/trace
echo "==> Would upgrade 1 requested outdated package"
echo "==> Fetching downloads for: some-app"
` + dir + `/` + childName + ` 120 &
echo $! > ` + dir + `/child.pid
` + strings.ReplaceAll(then, "CHILDPID", dir+"/child.pid") + `
`
	if err := os.WriteFile(filepath.Join(dir, "brew"), []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	return dir
}

func waitingManager(dir string) (*Manager, *waitRecorder) {
	rec := &waitRecorder{log: NewLog()}
	jm := NewManagerWithTools(
		func() (string, error) { return filepath.Join(dir, "brew"), nil },
		func() (string, error) { return "", os.ErrNotExist },
		rec.emit)
	jm.waitPoll = 40 * time.Millisecond
	jm.quietBefore = 300 * time.Millisecond
	jm.stuckAfter = 1200 * time.Millisecond
	return jm, rec
}

func processAlive(pid int) bool {
	out, _ := exec.Command("ps", "-o", "pid=", "-p", strconv.Itoa(pid)).Output()
	return strings.TrimSpace(string(out)) != ""
}

func TestJobWaitingOnDiskImageThenStuckThenCancelled(t *testing.T) {
	dir := fakeBrewDir(t, "hdiutil", "wait")
	jm, rec := waitingManager(dir)
	id := jm.Start("Upgrade some-app", "fetch")

	waitFor(t, "disk image wait", func() bool { return slices.Contains(rec.reasons(), WaitDiskImage) })
	waitFor(t, "stuck wait", func() bool { return slices.Contains(rec.reasons(), WaitDiskImageStuck) })
	if got := rec.log.Recent(1)[0].Waiting; !strings.Contains(got, "download is fine") {
		t.Errorf("the log should say what it waits on, got %q", got)
	}

	raw, err := os.ReadFile(filepath.Join(dir, "child.pid"))
	if err != nil {
		t.Fatal(err)
	}
	child, _ := strconv.Atoi(strings.TrimSpace(string(raw)))
	if !processAlive(child) {
		t.Fatal("fake hdiutil should be running")
	}

	if !jm.Cancel(id) {
		t.Fatal("cancel found no job")
	}
	waitFor(t, "job done", func() bool { _, ok := rec.done(); return ok })
	waitFor(t, "fake hdiutil stopped with brew", func() bool { return !processAlive(child) })
	if got := rec.log.Recent(1)[0].Waiting; got != "" {
		t.Errorf("a finished job should not be waiting, got %q", got)
	}
}

func TestJobWaitingClearsWhenOutputResumes(t *testing.T) {
	dir := fakeBrewDir(t, "hdiutil", "sleep 1\necho '==> Installing Cask some-app'\nsleep 1\nkill $(cat CHILDPID)")
	jm, rec := waitingManager(dir)
	jm.stuckAfter = time.Hour
	jm.Start("Upgrade some-app", "fetch")
	waitFor(t, "disk image wait", func() bool { return slices.Contains(rec.reasons(), WaitDiskImage) })
	waitFor(t, "cleared", func() bool {
		r := rec.reasons()
		return len(r) >= 2 && r[len(r)-1] == ""
	})
}

func TestJobQuietWithoutDiskImageIsNotWaiting(t *testing.T) {
	dir := fakeBrewDir(t, "curl", "sleep 1.5\nkill $(cat CHILDPID)")
	jm, rec := waitingManager(dir)
	jm.Start("Upgrade some-app", "fetch")
	waitFor(t, "job done", func() bool { _, ok := rec.done(); return ok })
	if r := rec.reasons(); len(r) != 0 {
		t.Errorf("a quiet download is not stuck, got %v", r)
	}
}

func TestJobWaitingOnPassword(t *testing.T) {
	dir := fakeBrewDir(t, "sudo", "wait")
	jm, rec := waitingManager(dir)
	id := jm.Start("Upgrade some-app", "fetch")
	waitFor(t, "password wait", func() bool { return slices.Contains(rec.reasons(), WaitPassword) })
	jm.Cancel(id)
	waitFor(t, "job done", func() bool { _, ok := rec.done(); return ok })
}
