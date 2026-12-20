package app

import (
	"context"
	"sync"
)

// onlyLatest runs one thing at a time, stopping the previous one when a new
// one starts. The zero value is ready to use.
type onlyLatest struct {
	mu   sync.Mutex
	stop context.CancelFunc
}

// start cancels whatever is running and returns a context for what replaces
// it, with a function to call when that's finished.
func (l *onlyLatest) start(parent context.Context) (context.Context, context.CancelFunc) {
	ctx, cancel := context.WithCancel(parent)
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.stop != nil {
		l.stop()
	}
	l.stop = cancel
	return ctx, cancel
}

// cancel stops whatever is running.
func (l *onlyLatest) cancel() {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.stop != nil {
		l.stop()
		l.stop = nil
	}
}
