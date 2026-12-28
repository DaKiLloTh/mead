//go:build !darwin || server

package keychain

// Default is the Store the app uses. Outside the shipped Mac app (the browser
// test build, other systems) it is memory only, so nothing reaches a real
// Keychain.
func Default() Store { return &Memory{} }
