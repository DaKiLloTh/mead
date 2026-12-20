package app

import (
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// jobPrefix starts the ID of a job's notification. The rest is the job's ID.
const jobPrefix = "job:"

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

// jobDone tells the user a job has finished, if they're in another app and
// haven't said no to notifications.
func (n *notifier) jobDone(id, title, body string) error {
	if n == nil || n.inFront() {
		return nil
	}
	// macOS reports "no" as an error, and it's nothing to bother the user with.
	if ok, err := n.allowed(); err != nil || !ok {
		return nil
	}
	return n.send(jobPrefix+id, title, body)
}

// NotifyJobDone shows a notification for a finished job, unless mead is in
// front. It does nothing where mead can't show them, such as `wails3 dev`.
func (a *App) NotifyJobDone(id, title, body string) error {
	return a.notify.jobDone(id, title, body)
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

// openNotification brings mead forward at the job whose notification was clicked.
func openNotification(notificationID string) {
	id, ok := strings.CutPrefix(notificationID, jobPrefix)
	if !ok {
		return
	}
	wails := application.Get()
	if window, found := wails.Window.GetByName(MainWindow); found {
		window.Restore()
		window.Focus()
	}
	wails.Event.Emit("job:show", id)
}
