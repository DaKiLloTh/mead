package jobs

import (
	"mead/internal/dryrun"
	"mead/internal/redact"
)

// StartTask runs a change that mead makes itself, with no brew command, as a
// job in the brew queue: it waits for the jobs ahead, the snapshot of what is
// installed is saved first, and it shows in the job console and History like
// any other. run prints its progress through out. With dry run on it prints
// "dry run: would <dry>" and changes nothing.
func (jm *Manager) StartTask(title, command, dry string, onDone func(success bool), run func(out func(line string)) error) string {
	id := newJobID()
	out := func(line string) {
		jm.emit(eventJobOutput, OutputEvent{ID: id, Line: redact.Scrub(line), Stream: "stdout"})
	}
	task := func() {
		if dryrun.Enabled() {
			out(dryrun.Message(dry))
			jm.succeedDone(id, onDone)
			return
		}
		if err := run(out); err != nil {
			jm.failDone(id, onDone, err.Error())
			return
		}
		jm.succeedDone(id, onDone)
	}
	if jm.submit(laneBrew, id, StartEvent{ID: id, Title: title, Command: command}, ChangeInfo{Snapshot: true}, task) {
		go task()
	}
	return id
}
