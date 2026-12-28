//go:build !windows

// Package procgroup makes a command with a timeout really stop on time.
package procgroup

import (
	"os/exec"
	"syscall"
	"time"
)

// Bound makes cmd (made with exec.CommandContext) stop when its context ends,
// along with everything it started. Without it, a child that outlives the
// command and keeps its output pipe open (a login shell's profile starting a
// helper, brew starting a worker) holds Run and Output until the child exits,
// long after the timeout. The command gets its own process group, which is
// killed as a whole, and WaitDelay stops waiting on the pipes after grace.
func Bound(cmd *exec.Cmd, grace time.Duration) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		if cmd.Process == nil {
			return nil
		}
		if err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL); err != nil {
			return cmd.Process.Kill()
		}
		return nil
	}
	cmd.WaitDelay = grace
}
