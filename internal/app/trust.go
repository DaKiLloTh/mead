package app

import (
	"context"
	"fmt"
	"strings"

	"mead/internal/brew"
	"mead/internal/store"
)

// ListTrust is everything Homebrew has been told to trust: taps, formulae,
// casks and external commands. It only reads. Homebrew doesn't date its
// entries, so each one carries the time mead last trusted it, when it did.
func (a *App) ListTrust() (brew.TrustList, error) {
	list, err := readTimeout(a.ctx, readQuick, func(ctx context.Context) (brew.TrustList, error) {
		return a.loadTrust(ctx)
	})
	if err != nil {
		return brew.TrustList{}, err
	}
	history := a.store.Snapshot().History
	for i := range list.Entries {
		list.Entries[i].TrustedAt = trustedAt(history, list.Entries[i])
	}
	return list, nil
}

func (a *App) loadTrust(ctx context.Context) (brew.TrustList, error) {
	if a.trustList != nil {
		return a.trustList(ctx)
	}
	return brew.LoadTrust(ctx)
}

// TrustAdd lets Homebrew load one tap, formula, cask or external command
// (kind is "tap", "formula", "cask" or "command"). It runs brew trust, so
// the screen asks first: trusted code can run on this Mac. Never offered to an
// assistant.
func (a *App) TrustAdd(kind, name string) string {
	return a.changeTrust(true, brew.TrustKind(kind), name)
}

// TrustRemove stops trusting what TrustAdd or a terminal trusted. Anything
// already installed stays installed.
func (a *App) TrustRemove(kind, name string) string {
	return a.changeTrust(false, brew.TrustKind(kind), name)
}

func (a *App) changeTrust(trust bool, kind brew.TrustKind, name string) string {
	verb, action := "Untrust", "untrust"
	if trust {
		verb, action = "Trust", "trust"
	}
	title := fmt.Sprintf("%s %s %s", verb, kind, name)
	args, err := brew.TrustArgs(trust, kind, name)
	if err != nil {
		return a.job().Fail(title, err.Error())
	}
	return a.job().StartTracked(title, a.record(action, name, kind == brew.TrustCask), args...)
}

// trustedAt is when mead last trusted the entry, from History: the newest
// successful "trust" of it, unless a later successful "untrust" of it (or of
// its tap, which drops what was trusted inside it) undid that.
func trustedAt(history []store.HistoryEntry, e brew.TrustEntry) string {
	at := ""
	for _, h := range history {
		if !h.Success || (h.Action != "trust" && h.Action != "untrust") {
			continue
		}
		name := strings.ToLower(h.Name)
		switch {
		case h.Action == "trust" && name == strings.ToLower(e.Name) && h.IsCask == (e.Kind == brew.TrustCask):
			at = h.Time
		case h.Action == "untrust" && (name == strings.ToLower(e.Name) ||
			(e.Kind != brew.TrustTap && name == strings.ToLower(e.Tap))):
			at = ""
		}
	}
	return at
}
