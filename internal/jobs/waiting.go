package jobs

import (
	"context"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
)

const eventJobWaiting = "job:waiting"

// Reasons a quiet job can be waiting. The frontend writes the sentence for
// each, so these are keys, not text.
const (
	// WaitDiskImage: brew is waiting for macOS to open a disk image.
	WaitDiskImage = "diskImage"
	// WaitDiskImageStuck: the same, for long enough that macOS's disk
	// service is probably not answering at all.
	WaitDiskImageStuck = "diskImageStuck"
	// WaitPassword: a sudo process is waiting for a password.
	WaitPassword = "password"
)

const (
	// quietBefore is how long a job prints nothing before mead looks at what
	// it is waiting on. A download or a build is quiet for long stretches
	// too, which is why only a known process names a reason.
	quietBefore = 15 * time.Second
	// stuckAfter is how long a disk image wait goes on before mead says the
	// disk service may not be answering.
	stuckAfter = 60 * time.Second
	// waitPoll is how often a running job is checked.
	waitPoll = 3 * time.Second
	// psTimeout bounds reading the process list.
	psTimeout = 2 * time.Second
)

// WaitingEvent is emitted when a job starts or stops waiting on something
// macOS is doing. An empty Reason means it is no longer waiting.
type WaitingEvent struct {
	ID     string `json:"id"`
	Reason string `json:"reason"`
}

// waitingText is the plain sentence for a reason, for the job log that an
// assistant reads. The frontend has its own translated copy.
func waitingText(reason string) string {
	switch reason {
	case WaitDiskImage:
		return "The download is done. macOS is opening the disk image, which can take a while for a large app. A macOS window (a license agreement or a security prompt) may be waiting for an answer."
	case WaitDiskImageStuck:
		return "macOS has been opening the disk image for over a minute and may not be answering about its disks. The download is fine. Cancelling the job, restarting the Mac and trying again usually clears it; running the upgrade again reuses the finished download."
	case WaitPassword:
		return "A password prompt is probably waiting on screen, perhaps hidden behind another window."
	}
	return ""
}

type procInfo struct {
	pid, ppid int
	name      string // base name of the executable
}

// readProcs lists every process with ps. It only reads. It never runs
// diskutil or hdiutil, which hang when macOS's disk service does.
func readProcs(ctx context.Context) ([]procInfo, error) {
	ctx, cancel := context.WithTimeout(ctx, psTimeout)
	defer cancel()
	// -A and -o work on both macOS (BSD) ps and Linux procps. BSD-style "-axo"
	// is an error on procps, which reads -x as an unsupported SysV option.
	out, err := exec.CommandContext(ctx, "ps", "-A", "-o", "pid=,ppid=,comm=").Output()
	if err != nil {
		return nil, err
	}
	return parseProcs(string(out)), nil
}

func parseProcs(out string) []procInfo {
	var procs []procInfo
	for line := range strings.SplitSeq(out, "\n") {
		f := strings.Fields(line)
		if len(f) < 3 {
			continue
		}
		pid, err1 := strconv.Atoi(f[0])
		ppid, err2 := strconv.Atoi(f[1])
		if err1 != nil || err2 != nil {
			continue
		}
		// comm is a path and may contain spaces; only its base name matters.
		// Skip the two numbers by position: searching for the ppid text would
		// match inside a longer pid (pid 1001, ppid 100).
		rest := strings.TrimLeft(line, " \t")
		rest = strings.TrimLeft(rest[len(f[0]):], " \t")
		path := strings.TrimSpace(rest[len(f[1]):])
		procs = append(procs, procInfo{pid: pid, ppid: ppid, name: filepath.Base(path)})
	}
	return procs
}

// diskImageProcs open a disk image: brew runs diskutil, or hdiutil as its
// fallback, and macOS's DiskImages helpers do the work.
var diskImageProcs = map[string]bool{
	"hdiutil": true, "diskutil": true, "diskimages-helper": true, "diskimagesiod": true,
	"DiskImageMounter": true, "hdik": true,
}

// waitingOn names what the process tree under root is waiting on, or "".
// quiet is how long the job has printed nothing; quietBefore and stuckAfter
// are the two thresholds.
func waitingOn(procs []procInfo, root int, quiet, quietBefore, stuckAfter time.Duration) string {
	if quiet < quietBefore {
		return ""
	}
	children := map[int][]procInfo{}
	for _, p := range procs {
		children[p.ppid] = append(children[p.ppid], p)
	}
	var disk, pass bool
	seen := map[int]bool{root: true}
	queue := []int{root}
	for len(queue) > 0 {
		pid := queue[0]
		queue = queue[1:]
		for _, c := range children[pid] {
			if seen[c.pid] {
				continue
			}
			seen[c.pid] = true
			queue = append(queue, c.pid)
			switch {
			case diskImageProcs[c.name]:
				disk = true
			case c.name == "sudo" && len(children[c.pid]) == 0:
				// A sudo that has started nothing is still asking for a password.
				pass = true
			}
		}
	}
	switch {
	case disk && quiet >= stuckAfter:
		return WaitDiskImageStuck
	case disk:
		return WaitDiskImage
	case pass:
		return WaitPassword
	}
	return ""
}

// touch records that job id just printed something.
func (jm *Manager) touch(id string) {
	if v, ok := jm.lastOut.Load(id); ok {
		v.(*atomic.Int64).Store(time.Now().UnixNano())
	}
}

// watchWaiting checks a running job every few seconds and says what it is
// waiting on while it prints nothing. The returned function stops it.
func (jm *Manager) watchWaiting(id string, pid int) (stop func()) {
	last := &atomic.Int64{}
	last.Store(time.Now().UnixNano())
	jm.lastOut.Store(id, last)
	done := make(chan struct{})
	finished := make(chan struct{})
	go func() {
		defer close(finished)
		t := time.NewTicker(jm.waitPoll)
		defer t.Stop()
		current := ""
		for {
			select {
			case <-done:
				return
			case <-t.C:
			}
			quiet := time.Since(time.Unix(0, last.Load()))
			next := ""
			if quiet >= jm.quietBefore {
				if procs, err := jm.procs(context.Background()); err == nil {
					next = waitingOn(procs, pid, quiet, jm.quietBefore, jm.stuckAfter)
				}
			}
			if next != current {
				current = next
				jm.emit(eventJobWaiting, WaitingEvent{ID: id, Reason: current})
			}
		}
	}()
	return func() {
		close(done)
		<-finished
		jm.lastOut.Delete(id)
	}
}

// killGroup stops a job's process and everything it started.
func killGroup(cmd *exec.Cmd) {
	if cmd.Process == nil {
		return
	}
	if err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL); err != nil {
		_ = cmd.Process.Kill()
	}
}
