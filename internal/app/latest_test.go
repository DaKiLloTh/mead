package app

import (
	"context"
	"testing"
)

func TestOnlyLatest(t *testing.T) {
	var l onlyLatest
	l.cancel() // nothing running

	first, doneFirst := l.start(context.Background())
	second, doneSecond := l.start(context.Background())
	defer doneSecond()
	if first.Err() == nil {
		t.Error("starting again should stop the first one")
	}
	doneFirst()
	if second.Err() != nil {
		t.Error("the first one finishing stopped the second")
	}
	l.cancel()
	if second.Err() == nil {
		t.Error("cancel should stop what's running")
	}
}
