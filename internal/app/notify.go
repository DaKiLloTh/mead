package app

import (
	"strings"

	"mead/internal/brew"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// jobPrefix starts the ID of a job's notification. The rest is the job's ID.
const jobPrefix = "job:"

// updatesNotification is the ID of the one about new updates. It replaces the
// last one, so they don't pile up.
const updatesNotification = "updates"

// notifier shows macOS notifications. Its parts are fields so tests can replace
// them.
type notifier struct {
	// inFront is true while the user is looking at mead.
	inFront func() bool
	// allowed asks for permission the first time. macOS remembers the answer, so
	// after that it only reports it.
	allowed func() (bool, error)
	send    func(id, title, body string) error
}

// show shows a notification, if the user is in another app and hasn't said no to
// them.
func (n *notifier) show(id, title, body string) error {
	if n == nil || n.inFront() {
		return nil
	}
	// macOS reports "no" as an error, and it's nothing to bother the user with.
	if ok, err := n.allowed(); err != nil || !ok {
		return nil
	}
	return n.send(id, title, body)
}

// away is true when a notification would be seen: mead isn't in front. It's
// also true where mead can't show notifications at all, so the check still runs.
func (n *notifier) away() bool { return n == nil || !n.inFront() }

// NotifyJobDone shows a notification for a finished job, unless mead is in
// front. It does nothing where mead can't show them, such as `wails3 dev`.
func (a *App) NotifyJobDone(id, title, body string) error {
	return a.notify.show(jobPrefix+id, title, body)
}

// anyWindowFocused is false when another app is in front.
func anyWindowFocused() bool {
	for _, window := range application.Get().Window.GetAll() {
		if window.IsFocused() {
			return true
		}
	}
	return false
}

// openNotification opens mead at what a clicked notification was about.
func (a *App) openNotification(id string) {
	if id == updatesNotification {
		a.openMain("go:updates")
		return
	}
	if name, ok := strings.CutPrefix(id, vulnNotificationPrefix); ok {
		if brew.ValidName(name) == nil {
			a.openMain(vulnCommand(name))
		} else {
			a.openMain("go:security")
		}
		a.menuBar.setVulns(0)
		return
	}
	if id == vulnsNotification {
		a.openMain("go:security")
		a.menuBar.setVulns(0)
		return
	}
	if job, ok := strings.CutPrefix(id, jobPrefix); ok {
		a.openMain("")
		application.Get().Event.Emit("job:show", job)
	}
}
