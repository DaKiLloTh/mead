package app

import (
	"errors"
	"reflect"
	"testing"
)

func TestJobNotifications(t *testing.T) {
	tests := []struct {
		name    string
		inFront bool
		allowed bool
		err     error
		asked   bool
		sent    []string
	}{
		{name: "in another app", allowed: true, asked: true, sent: []string{"job:7", "Upgrade wget", "Finished"}},
		{name: "mead is in front", inFront: true, allowed: true},
		{name: "said no", asked: true},
		{name: "said no, reported as an error", err: errors.New("not allowed"), asked: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var asked bool
			var sent []string
			a := &App{notify: &notifier{
				inFront: func() bool { return tt.inFront },
				allowed: func() (bool, error) { asked = true; return tt.allowed, tt.err },
				send:    func(id, title, body string) error { sent = []string{id, title, body}; return nil },
			}}
			if err := a.NotifyJobDone("7", "Upgrade wget", "Finished"); err != nil {
				t.Fatal(err)
			}
			if asked != tt.asked || !reflect.DeepEqual(sent, tt.sent) {
				t.Errorf("asked = %v, sent = %q; want %v, %q", asked, sent, tt.asked, tt.sent)
			}
		})
	}
}

func TestNotificationsUnavailable(t *testing.T) {
	// Tests don't run from an app bundle, like `wails3 dev`.
	a := &App{notify: newNotifier(t.Context(), nil)}
	if a.notify != nil {
		t.Fatal("got a notifier with no app bundle")
	}
	if err := a.NotifyJobDone("7", "Upgrade wget", "Finished"); err != nil {
		t.Error(err)
	}
}
