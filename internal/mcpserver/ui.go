package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"mead/internal/uimap"
)

// The three tools that know mead's screen. ui_map reads a list built into
// mead. The other two ask the running app to show something: they never
// click, type or change anything, so they need no approval.
const (
	UIMap      = "ui_map"
	UIOpenView = "ui_open_view"
	UIPoint    = "ui_point"
)

// maxTip is how long the text next to the pointer can be.
const maxTip = 160

// maxMapMatches is how many controls ui_map answers with.
const maxMapMatches = 8

// UIAnswer is what mead says about showing something on the screen.
type UIAnswer struct {
	// Done says mead's window did it.
	Done    bool   `json:"done"`
	Message string `json:"message"`
}

const guiNotRunning = "mead isn't open, so there is nothing to show it on. Tell the user where the control is in words, using ui_map."

// UI asks the running app to open a view or point at a control. target is a
// view name for UIOpenView and a control id for UIPoint.
func (r *Real) UI(ctx context.Context, action, target, tip string) (*UIAnswer, error) {
	res, err := SendChange(ctx, SocketPath(), ChangeRequest{Action: action, Name: target, Note: tip, Client: CallerName("")})
	if errors.Is(err, errNotRunning) {
		return &UIAnswer{Message: guiNotRunning}, nil
	}
	if err != nil {
		return nil, err
	}
	return &UIAnswer{Done: res.Done, Message: res.Message}, nil
}

type uiMapArgs struct {
	Query string `json:"query,omitempty" jsonschema:"what the user is looking for, such as 'run doctor', 'snooze an update' or 'text size'. Leave out to list the views"`
}

type uiViewArgs struct {
	View string `json:"view" jsonschema:"the view to open, one of the ids ui_map lists, such as installed, updates or maintenance"`
}

type uiPointArgs struct {
	ID  string `json:"id" jsonschema:"the control's id from ui_map, such as updates-upgrade-all"`
	Tip string `json:"tip,omitempty" jsonschema:"a few words shown next to the pointer, such as 'Click here to review them first'"`
}

type uiMatch struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	View  string `json:"view"`
	Does  string `json:"does"`
	Needs string `json:"needs,omitempty"`
}

type uiMapAnswer struct {
	Views   []uiMatch `json:"views,omitempty"`
	Matches []uiMatch `json:"matches,omitempty"`
	Note    string    `json:"note,omitempty"`
}

func matchOf(e uimap.Entry) uiMatch {
	return uiMatch{ID: e.ID, Label: e.Label, View: e.View, Does: e.Does, Needs: e.Needs}
}

// MapAnswer answers ui_map.
func MapAnswer(query string) uiMapAnswer {
	var a uiMapAnswer
	if strings.TrimSpace(query) == "" {
		for _, v := range uimap.Views() {
			if e, ok := uimap.ByID("nav-" + v); ok {
				a.Views = append(a.Views, matchOf(e))
			}
		}
		a.Note = "These are mead's views. Ask again with a query to find a control inside one."
		return a
	}
	for _, e := range uimap.Search(query, maxMapMatches) {
		a.Matches = append(a.Matches, matchOf(e))
	}
	if len(a.Matches) == 0 {
		a.Note = "Nothing matched. Try other words, or call ui_map with no query to list the views."
	} else {
		a.Note = "Use ui_point with an id to show the user where it is, or ui_open_view to open its view. An id with 'needs' is only on screen when that is true."
	}
	return a
}

// CleanTip makes the text shown by the pointer safe: one line, no control
// characters, a sensible length.
func CleanTip(tip string) string {
	tip = strings.Join(strings.Fields(CleanJobText(tip)), " ")
	if r := []rune(tip); len(r) > maxTip {
		tip = string(r[:maxTip-1]) + "…"
	}
	return tip
}

func addUITools(g guard, b Backend) {
	addTool(g, readOnly(UIMap, "Where things are in mead's own window. Give words for what the user wants, such as 'run doctor' or 'snooze an update', and get the matching controls with their ids, the view each is in and what it does. "+
		"With no query it lists the views. Use it to answer 'where is X' and 'how do I Y' about mead itself, then show the user with ui_point."),
		func(_ context.Context, _ *mcp.CallToolRequest, _ Permissions, a uiMapArgs) (*mcp.CallToolResult, any, error) {
			return asJSON(MapAnswer(a.Query))
		})
	addTool(g, readOnly(UIOpenView, "Opens one of mead's views in its window, such as updates or maintenance, so the user can see it. It only navigates: it never clicks or changes anything. "+
		"Use ui_map to find the view's id. Say in the chat what you opened."),
		func(ctx context.Context, _ *mcp.CallToolRequest, _ Permissions, a uiViewArgs) (*mcp.CallToolResult, any, error) {
			if !uimap.IsView(a.View) {
				return nil, nil, fmt.Errorf("%q isn't a view. Use one of: %s", a.View, strings.Join(uimap.Views(), ", "))
			}
			return answer(b.UI(ctx, UIOpenView, a.View, ""))
		})
	addTool(g, readOnly(UIPoint, "Shows the user where a control is: a pointer flies to it in mead's window, with a ring around it and your tip beside it. It never clicks the control: the user does. "+
		"Opens the control's view first if needed. Controls that need something open (a package dialog, the chat panel) can only be shown while it is open. Use ui_map to find the id."),
		func(ctx context.Context, _ *mcp.CallToolRequest, _ Permissions, a uiPointArgs) (*mcp.CallToolResult, any, error) {
			if _, ok := uimap.ByID(a.ID); !ok {
				return nil, nil, fmt.Errorf("%q isn't a known control. Use ui_map to find its id", a.ID)
			}
			return answer(b.UI(ctx, UIPoint, a.ID, CleanTip(a.Tip)))
		})
}
