//go:build darwin && !server

package toolbar

/*
#cgo CFLAGS: -fobjc-arc
#cgo LDFLAGS: -framework Cocoa
#include <stdlib.h>
#include "toolbar_darwin.h"
*/
import "C"

import (
	"sync/atomic"
	"unsafe"
)

// Available is true when the window has a toolbar to fill in.
const Available = true

var onClick atomic.Pointer[func(Button)]

//export meadToolbarClicked
func meadToolbarClicked(button C.int) {
	if f := onClick.Load(); f != nil {
		(*f)(Button(button))
	}
}

// Apply shows the state in the toolbar of an NSWindow, adding the toolbar the
// first time. clicked is called when a button is. Call it on the main thread.
func Apply(window unsafe.Pointer, s State, clicked func(Button)) {
	onClick.Store(&clicked)

	var strs []unsafe.Pointer
	str := func(s string) *C.char {
		c := C.CString(s)
		strs = append(strs, unsafe.Pointer(c))
		return c
	}
	C.meadToolbarApply(window, C.MeadToolbarState{
		title:       str(s.Title),
		subtitle:    str(s.Subtitle),
		searchLabel: str(s.SearchLabel),
		searchHint:  str(s.SearchHint),
		updateLabel: str(s.UpdateLabel),
		updating:    C.bool(s.Updating),
		enabled:     C.bool(s.Enabled),
		titleLeft:   C.double(s.TitleLeft),
	})
	for _, p := range strs {
		C.free(p)
	}
}
