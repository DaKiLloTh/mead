package app

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"mead/internal/mcpserver"
	"mead/internal/uimap"
)

// UIEventName is the event the window listens to, to open a view or point at
// a control for an assistant (ui_open_view, ui_point).
const UIEventName = "assistant:ui"

// UIEvent is what the window is asked to show.
type UIEvent struct {
	// ID matches the answer the window gives back with UIReport.
	ID int `json:"id"`
	// Action is ui_open_view or ui_point.
	Action string `json:"action"`
	// Target is a view for ui_open_view, a control id for ui_point.
	Target string `json:"target"`
	Tip    string `json:"tip,omitempty"`
}

// uiWait is how long mead waits for the window to say it showed it.
const uiWait = 4 * time.Second

type uiReport struct {
	ok      bool
	message string
}

// uiState tracks what the window was asked to show. Fields are replaced in
// tests.
type uiState struct {
	mu      sync.Mutex
	seq     int
	waiting map[int]chan uiReport
	emit    func(UIEvent)
	wait    time.Duration
}

func (u *uiState) send(e UIEvent) {
	if u.emit != nil {
		u.emit(e)
		return
	}
	if app := application.Get(); app != nil {
		app.Event.Emit(UIEventName, e)
	}
}

// UIReport is how the window answers a UIEvent: whether it showed it, and
// what to tell the assistant.
func (a *App) UIReport(id int, ok bool, message string) {
	u := &a.ui
	u.mu.Lock()
	ch := u.waiting[id]
	delete(u.waiting, id)
	u.mu.Unlock()
	if ch != nil {
		ch <- uiReport{ok: ok, message: message}
	}
}

// assistantUI shows something in the window for an assistant. It changes
// nothing, so it asks no approval: the pointer only shows, and the user does
// the clicking.
func (a *App) assistantUI(ctx context.Context, req mcpserver.ChangeRequest) mcpserver.ChangeResult {
	refuse := func(msg string) mcpserver.ChangeResult { return mcpserver.ChangeResult{Message: msg} }
	switch req.Action {
	case mcpserver.UIOpenView:
		if !uimap.IsView(req.Name) {
			return refuse(fmt.Sprintf("%q isn't a view.", req.Name))
		}
	case mcpserver.UIPoint:
		if _, ok := uimap.ByID(req.Name); !ok {
			return refuse(fmt.Sprintf("%q isn't a known control.", req.Name))
		}
	}
	u := &a.ui
	u.mu.Lock()
	u.seq++
	id := u.seq
	if u.waiting == nil {
		u.waiting = map[int]chan uiReport{}
	}
	ch := make(chan uiReport, 1)
	u.waiting[id] = ch
	wait := u.wait
	u.mu.Unlock()
	if wait == 0 {
		wait = uiWait
	}
	u.send(UIEvent{ID: id, Action: req.Action, Target: req.Name, Tip: mcpserver.CleanTip(req.Note)})
	select {
	case r := <-ch:
		return mcpserver.ChangeResult{Done: r.ok, Message: r.message}
	case <-time.After(wait):
	case <-ctx.Done():
	}
	u.mu.Lock()
	delete(u.waiting, id)
	u.mu.Unlock()
	return refuse("mead is running but its window didn't answer. It may be closed. Ask the user to open the mead window.")
}
