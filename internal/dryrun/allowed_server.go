//go:build server

package dryrun

// honoured is true in the server build, the one used for testing in a browser.
func honoured() bool { return true }
