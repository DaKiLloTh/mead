//go:build !windows

package projectscan

import "syscall"

const noFollow = syscall.O_NOFOLLOW
