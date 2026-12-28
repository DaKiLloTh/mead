package keychain

import (
	"errors"
	"testing"
)

func TestMemoryStore(t *testing.T) {
	m := &Memory{}
	if _, err := m.Get(); !errors.Is(err, ErrNotFound) {
		t.Fatalf("empty store: %v", err)
	}
	if err := m.Set("one"); err != nil {
		t.Fatal(err)
	}
	if err := m.Set("two"); err != nil {
		t.Fatal(err)
	}
	if got, _ := m.Get(); got != "two" {
		t.Fatalf("got %q", got)
	}
	if err := m.Delete(); err != nil {
		t.Fatal(err)
	}
	if err := m.Delete(); err != nil {
		t.Fatalf("deleting nothing should be fine: %v", err)
	}
	if _, err := m.Get(); !errors.Is(err, ErrNotFound) {
		t.Fatalf("after delete: %v", err)
	}
	if m.Calls["set"] != 2 || m.Calls["delete"] != 2 {
		t.Errorf("calls: %v", m.Calls)
	}
}

func TestMemoryStoreErrors(t *testing.T) {
	boom := errors.New("locked")
	m := &Memory{Err: boom}
	if _, err := m.Get(); err != boom {
		t.Error(err)
	}
	if err := m.Set("x"); err != boom {
		t.Error(err)
	}
	if err := m.Delete(); err != boom {
		t.Error(err)
	}
}

// Under go test the default is never the real Keychain.
func TestDefaultIsMemoryUnderTest(t *testing.T) {
	if _, ok := Default().(*Memory); !ok {
		t.Fatalf("Default() = %T, want *Memory under go test", Default())
	}
}
