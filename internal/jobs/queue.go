package jobs

import (
	"context"
	"os/exec"
	"strings"
	"sync"
)

// Jobs that change something run one at a time, so two of them never fight
// over Homebrew's lock or leave half-finished work. A job that only reads
// (info, search, outdated, doctor) never waits and never makes another wait.
//
// There are two queues, because the App Store's mas has no Homebrew lock:
// a brew job doesn't wait for a mas job, only for other changing brew jobs.
// Jobs run in the order they were asked for. A failed job doesn't stop the
// ones behind it.
const (
	laneBrew = "brew"
	laneMas  = "mas"
)

// Why a job left the queue without running.
const (
	errCancelledQueued = "Cancelled before it started."
	errDroppedQuit     = "mead quit before this job could start."
)

// DropQuit is the reason given to OnDropped when mead quits with jobs waiting.
const DropQuit = "quit"

type queueState struct {
	mu     sync.Mutex
	lanes  map[string]*lane
	closed bool
	// dropped is told about each queued job that mead quit before it could run.
	dropped func(title, reason string)
	// before is told of each job that is about to change packages, just
	// before it runs. See SetBeforeChange.
	before func(ctx context.Context, c ChangeInfo) bool
}

// ChangeInfo is what the before-change hook is told about a job.
type ChangeInfo struct {
	Title string
	// Cmds are the job's brew commands.
	Cmds [][]string
	// UpgradeAll is true for the job that upgrades everything outdated. It is
	// the kind the caller gave the job, not read from its title or commands
	// (with packages snoozed, Upgrade all names the rest).
	UpgradeAll bool
	// Snapshot asks for the snapshot even though no brew command changes
	// packages, for a job that removes Homebrew's record of one itself.
	Snapshot bool
}

// hookState is a job that has a before-change hook to wait for. It lets Cancel
// stop the job while the hook runs and in the gap before brew starts.
type hookState struct {
	ctx       context.Context
	cancel    context.CancelFunc
	cancelled bool
}

type lane struct {
	runID, runTitle string
	pending         []*pendingJob
}

type pendingJob struct {
	id, title string
	run       func()
}

func (q *queueState) lane(name string) *lane {
	if q.lanes == nil {
		q.lanes = map[string]*lane{}
	}
	l := q.lanes[name]
	if l == nil {
		l = &lane{}
		q.lanes[name] = l
	}
	return l
}

// OnDropped sets what to do with a queued job that mead quit before it could
// run. The App uses it to leave a note in History.
func (jm *Manager) OnDropped(f func(title, reason string)) {
	jm.queue.mu.Lock()
	defer jm.queue.mu.Unlock()
	jm.queue.dropped = f
}

// SetBeforeChange sets what to do just before a job that changes packages
// runs: the App saves a snapshot of what is installed. It is told the job's
// title, its brew commands and its kind, runs where the job would have run, and
// the job waits for it only until it has read what is installed. Its context
// ends if the job is cancelled meanwhile, and the job then never runs. It says whether a
// snapshot is on its way, and the job then notes it in its output. Taking too
// long or failing never stops the job.
func (jm *Manager) SetBeforeChange(f func(ctx context.Context, c ChangeInfo) bool) {
	jm.queue.mu.Lock()
	defer jm.queue.mu.Unlock()
	jm.queue.before = f
}

// touchesPackages reports whether any of the brew commands changes which
// packages are installed or their versions.
func touchesPackages(cmds [][]string) bool {
	for _, args := range cmds {
		for _, a := range args {
			if strings.HasPrefix(a, "-") {
				continue
			}
			switch a {
			case "install", "reinstall", "upgrade", "uninstall", "remove", "rm", "autoremove",
				"cleanup", "migrate", "untap", "bundle", "tap":
				return true
			}
			break
		}
	}
	return false
}

// withBefore wraps run so the before hook runs first, if there is one and the
// job touches packages. It reports the wrapped function, and whether it did.
// A job cancelled while the hook runs, or before it starts, never runs.
func (jm *Manager) withBefore(id string, info ChangeInfo, run func()) (func(), bool) {
	hook := jm.queue.before
	if hook == nil || (!info.Snapshot && !touchesPackages(info.Cmds)) {
		return run, false
	}
	ctx, cancel := context.WithCancel(context.Background())
	st := &hookState{ctx: ctx, cancel: cancel}
	jm.mu.Lock()
	if jm.pre == nil {
		jm.pre = map[string]*hookState{}
	}
	jm.pre[id] = st
	jm.mu.Unlock()
	return func() {
		if jm.hookCancelled(st) {
			jm.cancelledBeforeStart(id)
			return
		}
		noted := hook(ctx, info)
		if jm.hookCancelled(st) {
			jm.cancelledBeforeStart(id)
			return
		}
		if noted {
			jm.emit(eventJobOutput, OutputEvent{ID: id, Line: "Saving a snapshot of what was installed before this ran.", Stream: "stdout"})
		}
		run()
	}, true
}

func (jm *Manager) hookCancelled(st *hookState) bool {
	jm.mu.Lock()
	defer jm.mu.Unlock()
	return st.cancelled
}

// cancelledBeforeStart ends a job that was cancelled before brew was started.
func (jm *Manager) cancelledBeforeStart(id string) {
	jm.endNotRun(id, errCancelledQueued)
	jm.finish(DoneEvent{ID: id, Success: false, ExitCode: -1, Error: errCancelledQueued, Cancelled: true})
}

// track records the process of job id, so Cancel can stop it. A job that was
// cancelled in the moment before it started is stopped at once.
func (jm *Manager) track(id string, cmd *exec.Cmd) {
	jm.mu.Lock()
	jm.cmd[id] = cmd
	st := jm.pre[id]
	stop := st != nil && st.cancelled
	jm.mu.Unlock()
	if stop {
		killGroup(cmd)
	}
}

// OnNotRun calls f if job id ends without ever starting: it was cancelled while
// it waited, or mead quit before its turn. onDone is not called for such a job,
// because nothing ran and History has nothing to record, so a caller that
// waits for the job (an assistant's tool call) or has something to clean up
// asks for this too. f is called at once if that already happened.
func (jm *Manager) OnNotRun(id string, f func(reason string)) {
	jm.mu.Lock()
	if reason, ok := jm.notRun[id]; ok {
		jm.mu.Unlock()
		f(reason)
		return
	}
	if jm.notRunWait == nil {
		jm.notRunWait = map[string][]func(string){}
	}
	jm.notRunWait[id] = append(jm.notRunWait[id], f)
	jm.mu.Unlock()
}

// endNotRun tells the OnNotRun callers of job id.
func (jm *Manager) endNotRun(id, reason string) {
	jm.mu.Lock()
	fs := jm.notRunWait[id]
	delete(jm.notRunWait, id)
	if jm.notRun == nil {
		jm.notRun = map[string]string{}
	}
	if len(jm.notRun) > 200 {
		clear(jm.notRun)
	}
	jm.notRun[id] = reason
	if st := jm.pre[id]; st != nil {
		st.cancel()
		delete(jm.pre, id)
	}
	jm.mu.Unlock()
	for _, f := range fs {
		f(reason)
	}
}

// submit announces job id and decides whether it can run now. It reports true
// when the caller should run the job at once. Otherwise run is called later,
// when the jobs ahead have finished. A job with no lane never waits.
//
// The start event goes out before run can be called, so output never reaches
// the page ahead of the job it belongs to.
func (jm *Manager) submit(laneName, id string, ev StartEvent, info ChangeInfo, run func()) bool {
	q := &jm.queue
	if laneName == "" {
		jm.emit(eventJobStart, ev)
		return true
	}
	q.mu.Lock()
	defer q.mu.Unlock()
	if q.closed {
		// mead is quitting: report the job and drop it.
		jm.emit(eventJobStart, ev)
		jm.endNotRun(id, errDroppedQuit)
		jm.emit(eventJobDone, DoneEvent{ID: id, Success: false, ExitCode: -1, Error: errDroppedQuit, Cancelled: true})
		return false
	}
	l := q.lane(laneName)
	info.Title = ev.Title
	run, hooked := jm.withBefore(id, info, run)
	if l.runID == "" && len(l.pending) == 0 {
		l.runID, l.runTitle = id, ev.Title
		jm.emit(eventJobStart, ev)
		if hooked {
			// The hook can take a few seconds: don't hold up the caller.
			go run()
			return false
		}
		return true
	}
	l.pending = append(l.pending, &pendingJob{id: id, title: ev.Title, run: run})
	ev.Position, ev.WaitingFor = len(l.pending), l.runTitle
	jm.emit(eventJobStart, ev)
	return false
}

// finish reports job id as done, then lets the next job in its queue run.
func (jm *Manager) finish(d DoneEvent) {
	jm.mu.Lock()
	if st := jm.pre[d.ID]; st != nil {
		st.cancel()
		delete(jm.pre, d.ID)
	}
	delete(jm.progress, d.ID)
	jm.mu.Unlock()
	jm.emit(eventJobDone, d)
	jm.release(d.ID)
}

// release frees the place job id held in its queue and starts the next job.
func (jm *Manager) release(id string) {
	q := &jm.queue
	q.mu.Lock()
	for _, l := range q.lanes {
		if l.runID != id {
			continue
		}
		l.runID, l.runTitle = "", ""
		if q.closed || len(l.pending) == 0 {
			break
		}
		next := l.pending[0]
		l.pending = l.pending[1:]
		l.runID, l.runTitle = next.id, next.title
		jm.emit(eventJobQueue, QueueEvent{ID: next.id})
		jm.announce(l)
		q.mu.Unlock()
		go next.run()
		return
	}
	q.mu.Unlock()
}

// announce tells the page where each waiting job now stands. The caller holds
// the lock.
func (jm *Manager) announce(l *lane) {
	for i, p := range l.pending {
		jm.emit(eventJobQueue, QueueEvent{ID: p.id, Position: i + 1, WaitingFor: l.runTitle})
	}
}

// cancelQueued takes a job that hasn't started out of its queue and reports
// it as cancelled. It is false for any other job.
func (jm *Manager) cancelQueued(id string) bool {
	q := &jm.queue
	q.mu.Lock()
	for _, l := range q.lanes {
		for i, p := range l.pending {
			if p.id != id {
				continue
			}
			l.pending = append(l.pending[:i:i], l.pending[i+1:]...)
			jm.announce(l)
			q.mu.Unlock()
			// Nothing ran, so there is nothing for History to record.
			jm.endNotRun(id, errCancelledQueued)
			jm.emit(eventJobDone, DoneEvent{ID: id, Success: false, ExitCode: -1, Error: errCancelledQueued, Cancelled: true})
			return true
		}
	}
	q.mu.Unlock()
	return false
}

// RunNext moves a waiting job to the front of its queue, so it starts as soon
// as the running job finishes. It is false if the job isn't waiting.
func (jm *Manager) RunNext(id string) bool {
	q := &jm.queue
	q.mu.Lock()
	defer q.mu.Unlock()
	for _, l := range q.lanes {
		for i, p := range l.pending {
			if p.id != id {
				continue
			}
			if i > 0 {
				rest := append(append([]*pendingJob{}, l.pending[:i]...), l.pending[i+1:]...)
				l.pending = append([]*pendingJob{p}, rest...)
				jm.announce(l)
			}
			return true
		}
	}
	return false
}

// Queued is how many jobs are waiting for another to finish.
func (jm *Manager) Queued() int {
	q := &jm.queue
	q.mu.Lock()
	defer q.mu.Unlock()
	n := 0
	for _, l := range q.lanes {
		n += len(l.pending)
	}
	return n
}

// DropQueued is for when mead quits. Every job still waiting is reported as
// not run and handed to OnDropped, and no job starts after it. Running jobs
// are left alone.
func (jm *Manager) DropQueued(reason string) {
	q := &jm.queue
	q.mu.Lock()
	q.closed = true
	var dropped []*pendingJob
	for _, l := range q.lanes {
		dropped = append(dropped, l.pending...)
		l.pending = nil
	}
	f := q.dropped
	q.mu.Unlock()
	for _, p := range dropped {
		if f != nil {
			f(p.title, reason)
		}
		jm.endNotRun(p.id, errDroppedQuit)
		jm.emit(eventJobDone, DoneEvent{ID: p.id, Success: false, ExitCode: -1, Error: errDroppedQuit, Cancelled: true})
	}
}
