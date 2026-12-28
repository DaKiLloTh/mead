package jobs

import (
	"errors"
	"os/exec"

	"mead/internal/brew"
	"mead/internal/dryrun"
)

// StartSequence runs several brew commands one after another as one job. Like
// `brew upgrade` with several packages, a failure doesn't stop the rest, but
// the job is reported as failed. Cancelling does stop the rest.
func (jm *Manager) StartSequence(title string, onDone func(success bool), cmds ...[]string) string {
	id := newJobID()
	lane := ""
	for _, args := range cmds {
		if dryrun.BrewChanges(args) {
			lane = laneBrew
		}
	}
	run := func() {
		brewPath, err := jm.brewPath()
		if err != nil {
			jm.failDone(id, onDone, err.Error())
			return
		}
		var firstErr error
		for _, args := range cmds {
			_, err := jm.runPhase(id, brewPath, brew.Env(), args...)
			if err != nil && firstErr == nil {
				firstErr = err
			}
			var exit *exec.ExitError
			if errors.As(err, &exit) && !exit.Exited() {
				break // killed, by Cancel or otherwise
			}
		}
		if firstErr != nil {
			jm.failDone(id, onDone, firstErr.Error())
			return
		}
		jm.succeedDone(id, onDone)
	}
	if jm.submit(lane, id, StartEvent{ID: id, Title: title}, cmds, run) {
		go run()
	}
	return id
}
