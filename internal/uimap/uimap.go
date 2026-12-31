// Package uimap is the map of mead's screen: its views and their main
// controls, each with a stable id. The frontend puts the same id on the
// element as data-guide="<id>", so an assistant can say where something is
// (ui_map) and mead can point at it (ui_point).
//
// uimap.json is the one source. A frontend test (src/lib/guide.test.ts)
// checks it against the code: every id has an element in the source, every
// label matches the English text, and no control with an id is missing from
// the file.
package uimap

import (
	_ "embed"
	"encoding/json"
	"sort"
	"strings"
	"sync"
)

//go:embed uimap.json
var raw []byte

// Entry is one control, view or panel.
type Entry struct {
	// ID is the value of the element's data-guide attribute.
	ID string `json:"id"`
	// View is the view it is in (dashboard, installed, ...), shell for what
	// is always there, or dialog:NAME and panel:NAME for what has to be open.
	View string `json:"view"`
	// Tab is the Settings tab it is on.
	Tab string `json:"tab,omitempty"`
	// LabelKey is the translation key of its text, when it has one.
	LabelKey string `json:"labelKey,omitempty"`
	// Label is its English name, as the user sees it.
	Label string `json:"label"`
	// Does says what it is for, in one sentence.
	Does string `json:"does"`
	// Needs is what has to be true for it to be on screen, when it is not
	// always there.
	Needs string `json:"needs,omitempty"`
}

var (
	once    sync.Once
	entries []Entry
)

// All is every entry, in file order.
func All() []Entry {
	once.Do(func() {
		if err := json.Unmarshal(raw, &entries); err != nil {
			panic("uimap.json: " + err.Error())
		}
	})
	return entries
}

// ByID finds one entry.
func ByID(id string) (Entry, bool) {
	for _, e := range All() {
		if e.ID == id {
			return e, true
		}
	}
	return Entry{}, false
}

const navPrefix = "nav-"

// Views are the views the sidebar opens, such as installed or maintenance.
func Views() []string {
	var out []string
	for _, e := range All() {
		if v, ok := strings.CutPrefix(e.ID, navPrefix); ok && e.View == "shell" && v != "assistant" {
			out = append(out, v)
		}
	}
	return out
}

// IsView says whether name is one of Views.
func IsView(name string) bool {
	for _, v := range Views() {
		if v == name {
			return true
		}
	}
	return false
}

// Search finds the entries that match the words of a question, best first.
// A word matches the id, the label, the view and what the control does.
func Search(query string, limit int) []Entry {
	words := strings.FieldsFunc(strings.ToLower(query), func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9')
	})
	words = dropStopWords(words)
	type scored struct {
		e     Entry
		score int
		i     int
	}
	var hits []scored
	for i, e := range All() {
		s := 0
		label := strings.ToLower(e.Label)
		does := strings.ToLower(e.Does)
		id := strings.ReplaceAll(e.ID, "-", " ")
		view := strings.ToLower(e.View)
		for _, w := range words {
			switch {
			case strings.Contains(label, w):
				s += 4
			case strings.Contains(id, w):
				s += 3
			case strings.Contains(does, w):
				s += 2
			case strings.Contains(view, w):
				s++
			}
		}
		if s > 0 {
			hits = append(hits, scored{e, s, i})
		}
	}
	sort.SliceStable(hits, func(a, b int) bool { return hits[a].score > hits[b].score })
	if limit > 0 && len(hits) > limit {
		hits = hits[:limit]
	}
	out := make([]Entry, len(hits))
	for i, h := range hits {
		out[i] = h.e
	}
	return out
}

var stopWords = map[string]bool{
	"a": true, "an": true, "the": true, "is": true, "are": true, "where": true, "how": true, "do": true, "i": true,
	"to": true, "my": true, "can": true, "of": true, "in": true, "on": true, "for": true, "find": true, "what": true,
}

func dropStopWords(words []string) []string {
	out := words[:0:0]
	for _, w := range words {
		if !stopWords[w] {
			out = append(out, w)
		}
	}
	return out
}
