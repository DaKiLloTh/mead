//go:build !darwin

package security

import "errors"

// Casks, and so their app files, are only on macOS.
func trashItem(string) error { return errors.New("moving to the Trash is only supported on macOS") }
