package app

import (
	"log"

	"mead/internal/deeplink"
)

// openLink opens mead at a mead:// link. A link that isn't one mead knows is
// dropped, since anything on the Mac can send one.
func (a *App) openLink(raw string) {
	command, ok := linkCommand(raw)
	if !ok {
		log.Printf("ignored a link mead doesn't open (%d characters)", len(raw))
		return
	}
	a.openMain(command)
}

// linkCommand turns a link into the command the page carries out.
func linkCommand(raw string) (string, bool) {
	action, err := deeplink.Parse(raw)
	if err != nil {
		return "", false
	}
	return action.Command(), true
}
