//go:build darwin && !server

package app

import (
	"context"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

// newNotifier returns nil when mead isn't running from an app bundle, as in
// `wails3 dev`: macOS only shows notifications from one.
func newNotifier(ctx context.Context, clicked func(id string)) *notifier {
	center := notifications.New()
	center.OnNotificationResponse(func(result notifications.NotificationResult) {
		if result.Error == nil {
			clicked(result.Response.ID)
		}
	})
	if err := center.ServiceStartup(ctx, application.ServiceOptions{}); err != nil {
		return nil
	}
	return &notifier{
		inFront: anyWindowFocused,
		allowed: center.RequestNotificationAuthorization,
		send: func(id, title, body string) error {
			return center.SendNotification(notifications.NotificationOptions{ID: id, Title: title, Body: body})
		},
	}
}
