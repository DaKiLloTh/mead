//go:build !server

package dryrun

import "testing"

// honoured is false in the shipped app, so a release build ignores
// MEAD_DRY_RUN. It is true only while go test runs.
func honoured() bool { return testing.Testing() }
