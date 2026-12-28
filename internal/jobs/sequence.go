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
	return jm.startSequence(title, false, onDone, cmds)
}

// StartUpgradeAll is StartSequence for the job that upgrades everything
// outdated. mead saves a snapshot before it more often than before other jobs.
func (jm *Manager) StartUpgradeAll(title string, onDone func(success bool), cmds ...[]string) string {
	return jm.startSequence(title, true, onDone, cmds)
}

func (jm *Manager) startSequence(title string, upgradeAll bool, onDone func(success bool), cmds [][]string) string {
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
	if jm.submit(lane, id, StartEvent{ID: id, Title: title}, ChangeInfo{Cmds: cmds, UpgradeAll: upgradeAll}, run) {
		go run()
	}
	return id
}
