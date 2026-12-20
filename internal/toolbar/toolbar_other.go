//go:build !darwin || server

package toolbar

import "unsafe"

// Available is false where the page draws its own header: on Linux, and in the
// browser build.
const Available = false

// Apply does nothing here.
func Apply(unsafe.Pointer, State, func(Button)) {}
