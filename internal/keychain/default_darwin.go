//go:build darwin && !server

package keychain

import "testing"

// Default is the Store the app uses: the macOS Keychain. Under go test it is
// memory only, so a test can never read or write the real Keychain.
func Default() Store {
	if testing.Testing() {
		return &Memory{}
	}
	return system{}
}
