//go:build windows

// Package procgroup makes a command with a timeout really stop on time.
package procgroup

import (
	"os/exec"
	"time"
)

// Bound stops waiting on the command's pipes a while after its context ends.
func Bound(cmd *exec.Cmd, grace time.Duration) { cmd.WaitDelay = grace }
