//go:build darwin

package mcpserver

import (
	"net"
	"os/exec"
	"strconv"
	"strings"

	"golang.org/x/sys/unix"
)

// peerExecutable is the program on the other end of the socket, from the
// kernel, so it can't be made up by the other side.
func peerExecutable(conn *net.UnixConn) (string, error) {
	raw, err := conn.SyscallConn()
	if err != nil {
		return "", err
	}
	var pid int
	var sockErr error
	if err := raw.Control(func(fd uintptr) {
		pid, sockErr = unix.GetsockoptInt(int(fd), unix.SOL_LOCAL, unix.LOCAL_PEERPID)
	}); err != nil {
		return "", err
	}
	if sockErr != nil {
		return "", sockErr
	}
	return executableOf(pid)
}

// executableOf is a process's program. ps prints its full path on macOS.
func executableOf(pid int) (string, error) {
	out, err := exec.Command("/bin/ps", "-o", "comm=", "-p", strconv.Itoa(pid)).Output()
	return strings.TrimSpace(string(out)), err
}
