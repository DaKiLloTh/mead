package assistant

// EventName is the Wails event every chat update is sent on. The payload is an
// Event.
const EventName = "assistant:event"

// Event types.
const (
	// EventUser is what the user sent.
	EventUser = "user"
	// EventMessage is a piece of the assistant's reply. Append Text to the
	// reply in progress.
	EventMessage = "message"
	// EventThought is a piece of the assistant's reasoning, if it shares it.
	EventThought = "thought"
	// EventTool is a tool call starting or changing. Tool is the whole state of
	// the call, so a later event with the same Tool.ID replaces the earlier one.
	EventTool = "tool"
	// EventPlan is the assistant's plan. It replaces any earlier plan.
	EventPlan = "plan"
	// EventPermission is the assistant asking to do something that needs the
	// user's say-so. mead answered it already: Decision is "allowed" or
	// "refused".
	EventPermission = "permission"
	// EventRefused is a request mead refused outright (reading or writing a
	// file, or running a command). Method and Text say what.
	EventRefused = "refused"
	// EventDone ends a turn. StopReason says why.
	EventDone = "done"
	// EventError is something that went wrong. Text is for the user.
	EventError = "error"
	// EventState is a change of State.
	EventState = "state"
)

// States of the chat.
const (
	// StateOff is no agent running.
	StateOff = "off"
	// StateStarting is the agent starting up.
	StateStarting = "starting"
	// StateReady is the agent waiting for the user.
	StateReady = "ready"
	// StateBusy is the agent answering.
	StateBusy = "busy"
)

// Tool is a tool call as the user sees it.
type Tool struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	// Kind is read, edit, delete, move, search, execute, think, fetch or other.
	Kind string `json:"kind,omitempty"`
	// Status is pending, in_progress, completed or failed.
	Status string `json:"status"`
}

// PlanEntry is one step of the assistant's plan.
type PlanEntry struct {
	Content  string `json:"content"`
	Priority string `json:"priority,omitempty"`
	// Status is pending, in_progress or completed.
	Status string `json:"status"`
}

// Event is one update to the chat.
type Event struct {
	// Seq counts events from 1, so the UI can drop one it has already seen.
	Seq  int         `json:"seq"`
	Type string      `json:"type"`
	Text string      `json:"text,omitempty"`
	Tool *Tool       `json:"tool,omitempty"`
	Plan []PlanEntry `json:"plan,omitempty"`
	// StopReason is end_turn, max_tokens, max_turn_requests, refusal or cancelled.
	StopReason string `json:"stopReason,omitempty"`
	// State is the chat's state, on a state event.
	State string `json:"state,omitempty"`
	// Method is the ACP method that was refused.
	Method string `json:"method,omitempty"`
	// Decision is allowed or refused, on a permission event.
	Decision string `json:"decision,omitempty"`
}

// Chat is the whole conversation, for a panel that opens after it started.
type Chat struct {
	State string `json:"state"`
	// Agent is the ID of the agent running, or blank.
	Agent string `json:"agent"`
	// AgentName is what the agent calls itself, once it has said.
	AgentName string `json:"agentName,omitempty"`
	// Events is the conversation so far, oldest first, at most 500.
	Events []Event `json:"events"`
}
