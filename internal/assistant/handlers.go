package assistant

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"mead/internal/mcpserver"
)

type contentBlock struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

// blockText is the text of a content block. Other kinds are shown as a word,
// so the user sees something was there.
func blockText(raw json.RawMessage) string {
	var b contentBlock
	if json.Unmarshal(raw, &b) != nil {
		return ""
	}
	switch b.Type {
	case "text", "":
		return b.Text
	case "resource_link", "resource":
		return "[file]"
	default:
		return "[" + b.Type + "]"
	}
}

type updateParams struct {
	Update struct {
		Kind       string          `json:"sessionUpdate"`
		Content    json.RawMessage `json:"content"`
		ToolCallID string          `json:"toolCallId"`
		Title      *string         `json:"title"`
		ToolKind   *string         `json:"kind"`
		Status     *string         `json:"status"`
		Entries    []PlanEntry     `json:"entries"`
	} `json:"update"`
}

// handleNotify turns the agent's notifications into events.
func (m *Manager) handleNotify(p *proc, method string, params json.RawMessage) {
	if method != "session/update" {
		return
	}
	var u updateParams
	if json.Unmarshal(params, &u) != nil {
		return
	}
	up := u.Update
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.proc != p && m.state != StateStarting {
		return
	}
	switch up.Kind {
	case "agent_message_chunk":
		if t := blockText(up.Content); t != "" {
			m.add(Event{Type: EventMessage, Text: t})
		}
	case "agent_thought_chunk":
		if t := blockText(up.Content); t != "" {
			m.add(Event{Type: EventThought, Text: t})
		}
	case "tool_call", "tool_call_update":
		if up.ToolCallID == "" {
			return
		}
		t, known := p.tools[up.ToolCallID]
		t.ID = up.ToolCallID
		if up.Title != nil {
			t.Title = *up.Title
		}
		if up.ToolKind != nil {
			t.Kind = *up.ToolKind
		}
		if up.Status != nil {
			t.Status = *up.Status
		}
		if t.Status == "" {
			t.Status = "pending"
		}
		if t.Title == "" && !known {
			t.Title = "Working"
		}
		p.tools[up.ToolCallID] = t
		m.add(Event{Type: EventTool, Tool: &t})
	case "plan":
		m.add(Event{Type: EventPlan, Plan: up.Entries})
	}
}

// handleRequest answers what the agent asks of mead. mead offers nothing, so
// every file and terminal request is refused, and the user sees what was asked.
func (m *Manager) handleRequest(p *proc, method string, params json.RawMessage) (any, *rpcError) {
	switch {
	case method == "session/request_permission":
		return m.permission(params), nil
	case strings.HasPrefix(method, "fs/"), strings.HasPrefix(method, "terminal/"):
		m.emit(Event{Type: EventRefused, Method: method, Text: describeRefused(method, params)})
		return nil, &rpcError{Code: codeRefused, Message: "mead doesn't let assistants use files or commands. Use mead's tools."}
	}
	return nil, &rpcError{Code: codeMethodNotFound, Message: "method not found: " + method}
}

// describeRefused says what was asked for, from the request's parameters.
func describeRefused(method string, params json.RawMessage) string {
	var q struct {
		Path    string   `json:"path"`
		Command string   `json:"command"`
		Args    []string `json:"args"`
	}
	_ = json.Unmarshal(params, &q)
	what := q.Path
	if q.Command != "" {
		what = strings.TrimSpace(q.Command + " " + strings.Join(q.Args, " "))
	}
	if r := []rune(what); len(r) > 200 {
		what = string(r[:200]) + "…"
	}
	switch {
	case method == "fs/read_text_file":
		return "Asked to read " + what
	case method == "fs/write_text_file":
		return "Asked to write " + what
	case method == "terminal/create":
		return "Asked to run " + what
	}
	return "Asked for " + method
}

type permissionParams struct {
	ToolCall struct {
		Title string `json:"title"`
		Kind  string `json:"kind"`
	} `json:"toolCall"`
	Options []struct {
		ID   string `json:"optionId"`
		Kind string `json:"kind"`
	} `json:"options"`
}

// meadToolNames is every tool mead's MCP server offers.
func meadToolNames() []string {
	return slices.Concat(mcpserver.ReadTools, mcpserver.ChangeTools)
}

// isMeadTool is whether a tool call is one of mead's own tools, which asks for
// approval itself. Agents title a call to the MCP server called "mead" as
// "mcp__mead__<tool>", or "mead: <tool>" (Claude Code's adapter), so the title
// has to be one of those with the name of a tool mead really has. Reading,
// editing and running things are never mead's tools, whatever their title says.
func isMeadTool(title, kind string) bool {
	if kind != "other" && kind != "" {
		return false
	}
	t := strings.ToLower(strings.TrimSpace(title))
	for _, prefix := range []string{"mcp__mead__", "mead__", "mead: "} {
		if name, ok := strings.CutPrefix(t, prefix); ok {
			return slices.Contains(meadToolNames(), name)
		}
	}
	return false
}

// permission answers session/request_permission. The agent's own tools (files,
// commands, the web) are refused. mead's tools are allowed once, because mead
// asks the user for each change itself.
func (m *Manager) permission(params json.RawMessage) any {
	var q permissionParams
	_ = json.Unmarshal(params, &q)
	pick := func(kind string) string {
		for _, o := range q.Options {
			if o.Kind == kind {
				return o.ID
			}
		}
		return ""
	}
	title := q.ToolCall.Title
	if title == "" {
		title = "an action"
	}
	if isMeadTool(q.ToolCall.Title, q.ToolCall.Kind) {
		if id := pick("allow_once"); id != "" {
			m.emit(Event{Type: EventPermission, Text: title, Decision: "allowed", Method: "session/request_permission"})
			return map[string]any{"outcome": map[string]string{"outcome": "selected", "optionId": id}}
		}
	}
	m.emit(Event{Type: EventPermission, Text: fmt.Sprintf("Asked to use %s", title), Decision: "refused", Method: "session/request_permission"})
	if id := pick("reject_once"); id != "" {
		return map[string]any{"outcome": map[string]string{"outcome": "selected", "optionId": id}}
	}
	return map[string]any{"outcome": map[string]string{"outcome": "cancelled"}}
}
