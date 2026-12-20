// Package toolbar fills in the main window's toolbar on macOS. Wails can give a
// window an empty toolbar but has no way to put anything in it, so this talks to
// AppKit directly, using public APIs only. macOS draws the buttons, so they
// match the system it runs on (glass on macOS 26 and later).
package toolbar

// State is everything the toolbar shows. The page owns it, because that's where
// the translations are, and sends a new one whenever something changes.
type State struct {
	Title    string `json:"title"`
	Subtitle string `json:"subtitle"`

	SearchLabel string `json:"searchLabel"`
	SearchHint  string `json:"searchHint"`
	UpdateLabel string `json:"updateLabel"`

	// Updating is true while Homebrew updates.
	Updating bool `json:"updating"`
	// Enabled is false while the page shows a dialog. macOS draws the toolbar
	// over the page, so the dialog can't cover the buttons itself.
	Enabled bool `json:"enabled"`
	// TitleLeft is how far the title starts from the window's left edge, which
	// lines it up with the page beside the sidebar.
	TitleLeft float64 `json:"titleLeft"`
}

// Button is a toolbar button that was clicked.
type Button int

// These match the values in toolbar_darwin.m.
const (
	Search Button = iota
	Update
)

// Event is the name of the event the page gets when the button is clicked, or
// "" for a button there isn't one for.
func (b Button) Event() string {
	switch b {
	case Search:
		return "toolbar:search"
	case Update:
		return "toolbar:update"
	}
	return ""
}
