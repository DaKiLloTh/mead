package jobs

// StartEvent is emitted over the Wails event bus when a job begins.
type StartEvent struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	// Quiet marks a job the frontend should not treat as a foreground
	// interruption: it should not auto-open the job console or pop a
	// completion toast for it. The job still appears in the job list like
	// any other job, so it's visible if the user opens the console
	// themselves. Used by the periodic background `brew update` (see
	// jobs.Manager.StartQuietWithEnv and App.UpdateQuiet).
	Quiet bool `json:"quiet,omitempty"`
	// Interactive marks a job that's attached to a real pty and can
	// therefore accept input via App.SendJobInput -- currently only mas
	// upgrade jobs (see jobs.Manager.StartMas), which may need to answer a
	// sudo password prompt partway through. Lets the frontend show an input
	// box for this job without needing to guess from its output text.
	Interactive bool `json:"interactive,omitempty"`
	// Command is the command line a brew job runs, such as "brew upgrade jq".
	// The job log keeps it for a bug report. It is empty for other jobs.
	Command string `json:"command,omitempty"`
	// Position is the job's place in the queue when it has to wait for a job
	// that is changing Homebrew: 1 means it runs next. The jobs ahead of it
	// are Position in number, counting the running one. Zero means it started
	// at once. See QueueEvent.
	Position int `json:"position,omitempty"`
	// WaitingFor is the title of the running job a queued job waits for.
	WaitingFor string `json:"waitingFor,omitempty"`
}

// QueueEvent is emitted when a queued job's place changes, and when it leaves
// the queue to run (Position 0).
type QueueEvent struct {
	ID         string `json:"id"`
	Position   int    `json:"position"`
	WaitingFor string `json:"waitingFor,omitempty"`
}

// OutputEvent is emitted for each line of a job's combined stdout/stderr.
type OutputEvent struct {
	ID     string `json:"id"`
	Line   string `json:"line"`
	Stream string `json:"stream"` // "stdout" | "stderr"
}

// DoneEvent is emitted once when a job finishes (successfully or not).
type DoneEvent struct {
	ID       string `json:"id"`
	Success  bool   `json:"success"`
	ExitCode int    `json:"exitCode"`
	Error    string `json:"error,omitempty"`
	// Cancelled is true for a job that never started because it was cancelled
	// while it waited, or because mead quit first. It did not fail: nothing ran.
	Cancelled bool `json:"cancelled,omitempty"`
}
