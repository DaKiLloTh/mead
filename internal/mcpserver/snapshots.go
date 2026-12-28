package mcpserver

import (
	"fmt"
	"strings"
	"time"

	"mead/internal/snapshots"
)

// maxSnapshotRows is how many of each kind of difference an answer lists.
const maxSnapshotRows = 200

// SnapshotRef is one of the dated snapshots mead keeps of what is installed.
type SnapshotRef struct {
	ID     string `json:"id"`
	Taken  string `json:"taken"`
	Reason string `json:"reason"`
	// Changes is what differs from the snapshot before it, in words.
	Changes  string `json:"changes"`
	Formulae int    `json:"formulae"`
	Casks    int    `json:"casks"`
	Taps     int    `json:"taps"`
	Mas      int    `json:"mas"`
	Vscode   int    `json:"vscode"`
}

// SnapshotDiffAnswer is how this Mac differs from a snapshot.
type SnapshotDiffAnswer struct {
	Snapshot SnapshotRef `json:"snapshot"`
	// Added is installed now but wasn't in the snapshot.
	Added []snapshots.Item `json:"added"`
	// Removed was in the snapshot but isn't installed now.
	Removed []snapshots.Item `json:"removed"`
	// Updated are packages whose version differs: from the snapshot's to now.
	Updated []snapshots.Update `json:"updated"`
	// Truncated says a list was cut short.
	Truncated bool `json:"truncated,omitempty"`
}

var reasonWords = map[string]string{
	snapshots.ReasonManual:     "saved by the user",
	snapshots.ReasonAuto:       "saved by mead before a change",
	snapshots.ReasonUpgradeAll: "saved by mead before Upgrade all",
}

func snapshotRef(i snapshots.Info) SnapshotRef {
	reason := reasonWords[i.Reason]
	if reason == "" {
		reason = i.Reason
	}
	return SnapshotRef{
		ID: i.ID, Taken: i.Taken.Format(time.RFC3339), Reason: reason, Changes: i.Summary(),
		Formulae: i.Counts.Formulae, Casks: i.Counts.Casks, Taps: i.Counts.Taps, Mas: i.Counts.Mas, Vscode: i.Counts.Vscode,
	}
}

func snapshotRefs(list []snapshots.Info) []SnapshotRef {
	out := make([]SnapshotRef, 0, len(list))
	for _, i := range list {
		out = append(out, snapshotRef(i))
	}
	return out
}

func snapshotAnswer(d snapshots.Diff) *SnapshotDiffAnswer {
	a := &SnapshotDiffAnswer{Snapshot: snapshotRef(d.Info), Added: d.Added, Removed: d.Removed, Updated: d.Updated}
	cut := func(n int) int {
		if n > maxSnapshotRows {
			a.Truncated = true
			return maxSnapshotRows
		}
		return n
	}
	a.Added = a.Added[:cut(len(a.Added))]
	a.Removed = a.Removed[:cut(len(a.Removed))]
	a.Updated = a.Updated[:cut(len(a.Updated))]
	return a
}

// cleanSnapshotID accepts an id, or "" and "latest" for the newest.
func cleanSnapshotID(id string) (string, error) {
	id = strings.TrimSpace(id)
	if id == "" || strings.EqualFold(id, "latest") {
		return "", nil
	}
	if !snapshots.ValidID(id) {
		return "", fmt.Errorf("%q isn't a snapshot id. Use one from list_snapshots, such as 20261220-090000", id)
	}
	return id, nil
}
