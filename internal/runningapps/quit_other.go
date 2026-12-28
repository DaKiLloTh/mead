//go:build !darwin

package runningapps

import (
	"context"
	"errors"
)

type systemQuitter struct{}

func (systemQuitter) Quit(context.Context, App) error {
	return errors.New("asking an app to quit is only supported on macOS")
}
