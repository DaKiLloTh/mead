//go:build !darwin || server

package app

import "context"

// newNotifier returns nil: only the Mac app shows notifications.
func newNotifier(context.Context) *notifier { return nil }
