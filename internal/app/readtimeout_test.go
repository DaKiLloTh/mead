package app

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

func TestReadTimeoutStopsAStuckCommandAndSaysSo(t *testing.T) {
	began := time.Now()
	_, err := readTimeout(context.Background(), 50*time.Millisecond, func(ctx context.Context) (string, error) {
		<-ctx.Done() // a brew that never answers, killed with its context
		return "", errors.New("signal: killed")
	})
	if err == nil || !strings.Contains(err.Error(), "Try again") || !strings.Contains(err.Error(), "didn't answer") {
		t.Fatalf("err = %v", err)
	}
	if time.Since(began) > 2*time.Second {
		t.Errorf("took %v", time.Since(began))
	}
}

func TestReadTimeoutPassesResultsAndOtherErrorsThrough(t *testing.T) {
	v, err := readTimeout(context.Background(), time.Second, func(context.Context) (int, error) { return 7, nil })
	if v != 7 || err != nil {
		t.Errorf("got %v, %v", v, err)
	}
	boom := errors.New("boom")
	if _, err := readTimeout(context.Background(), time.Second, func(context.Context) (int, error) { return 0, boom }); !errors.Is(err, boom) {
		t.Errorf("err = %v", err)
	}
	// A nil context (an App not started) still works.
	if v, err := readTimeout(nil, time.Second, func(context.Context) (int, error) { return 1, nil }); v != 1 || err != nil { //nolint:staticcheck
		t.Errorf("nil parent: %v, %v", v, err)
	}
}

func TestReadTimeoutLeavesQuittingAlone(t *testing.T) {
	parent, cancel := context.WithCancel(context.Background())
	_, err := readTimeout(parent, time.Minute, func(ctx context.Context) (int, error) {
		cancel() // mead is quitting
		<-ctx.Done()
		return 0, ctx.Err()
	})
	if !errors.Is(err, context.Canceled) {
		t.Errorf("err = %v", err)
	}
}
