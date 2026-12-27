package app

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// How long a read-only brew command may take before mead gives up on it, so a
// stuck brew (a lock held by another brew, a network that never answers)
// shows an error with a way to try again, instead of a spinner for ever.
const (
	readQuick  = 30 * time.Second
	readNormal = 60 * time.Second
	readSlow   = 120 * time.Second
)

// readTimeout runs a read-only query with a time limit. When the limit passes
// it returns an error that says so. The command is killed with the context.
func readTimeout[T any](parent context.Context, limit time.Duration, f func(context.Context) (T, error)) (T, error) {
	if parent == nil {
		parent = context.Background()
	}
	ctx, cancel := context.WithTimeout(parent, limit)
	defer cancel()
	v, err := f(ctx)
	if err != nil && errors.Is(ctx.Err(), context.DeadlineExceeded) && parent.Err() == nil {
		var zero T
		return zero, fmt.Errorf("Homebrew didn't answer within %d seconds, so mead stopped waiting. Try again", int(limit.Seconds()))
	}
	return v, err
}
