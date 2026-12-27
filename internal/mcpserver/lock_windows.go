//go:build windows

package mcpserver

// lockFile has no cross-process lock here: mead's assistants are macOS only.
func lockFile(string) (func(), error) { return func() {}, nil }
