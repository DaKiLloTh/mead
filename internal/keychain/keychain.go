// Package keychain keeps mead's one secret, the optional GitHub token, in the
// macOS Keychain. The token is never written to mead's own files.
//
// The Keychain sits behind the Store interface so that tests and the browser
// test build use a Memory store and never touch the real one.
package keychain

import (
	"errors"
	"sync"
)

// ErrNotFound is what Get returns when nothing is saved.
var ErrNotFound = errors.New("nothing saved in the Keychain")

// The item mead keeps in the Keychain.
const (
	Service = "app.mead.github-token"
	Account = "mead"
)

// Store keeps one secret.
type Store interface {
	// Get returns the secret, or ErrNotFound.
	Get() (string, error)
	// Set saves the secret, replacing any earlier one.
	Set(secret string) error
	// Delete removes it. Deleting what isn't there is not an error.
	Delete() error
}

// Memory is a Store that lives in memory, for tests and the server build.
type Memory struct {
	mu     sync.Mutex
	secret string
	has    bool
	// Err, when set, is returned by every call, to test a locked Keychain.
	Err error
	// Calls counts the calls, by name.
	Calls map[string]int
}

func (m *Memory) count(name string) {
	if m.Calls == nil {
		m.Calls = map[string]int{}
	}
	m.Calls[name]++
}

// Get implements Store.
func (m *Memory) Get() (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.count("get")
	if m.Err != nil {
		return "", m.Err
	}
	if !m.has {
		return "", ErrNotFound
	}
	return m.secret, nil
}

// Set implements Store.
func (m *Memory) Set(secret string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.count("set")
	if m.Err != nil {
		return m.Err
	}
	m.secret, m.has = secret, true
	return nil
}

// Delete implements Store.
func (m *Memory) Delete() error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.count("delete")
	if m.Err != nil {
		return m.Err
	}
	m.secret, m.has = "", false
	return nil
}
