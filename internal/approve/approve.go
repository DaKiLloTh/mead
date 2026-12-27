// Package approve asks the person at the Mac to approve something with Touch
// ID or their login password, in the system's own prompt. Other programs
// can't answer that prompt for them, which is why mead uses it before doing
// anything an AI assistant asks for.
package approve

import (
	"errors"
	"log"
	"time"

	"mead/internal/dryrun"
)

// Timeout is how long the prompt waits before it counts as a no.
const Timeout = 2 * time.Minute

// ErrUnavailable means this Mac (or OS) can't show the prompt, so nothing can
// be approved.
var ErrUnavailable = errors.New("this computer can't ask for Touch ID or your password, so mead can't approve changes from assistants")

// Ask shows the prompt. reason finishes the sentence "mead is trying to …".
// It returns true only if the person approved. A variable so tests can stand
// in for the person.
var Ask = func(reason string) (bool, error) {
	// A dry run changes nothing, so there is nothing to approve, and a test
	// run can't answer the system's prompt.
	if dryrun.Enabled() {
		log.Println("dry run: would ask for approval to " + reason)
		return true, nil
	}
	return ask(reason)
}
