//go:build !darwin

package mcpserver

import (
	"net"
	"os"
	"strconv"

	"golang.org/x/sys/unix"
)

func peerExecutable(conn *net.UnixConn) (string, error) {
	raw, err := conn.SyscallConn()
	if err != nil {
		return "", err
	}
	var cred *unix.Ucred
	var sockErr error
	if err := raw.Control(func(fd uintptr) {
		cred, sockErr = unix.GetsockoptUcred(int(fd), unix.SOL_SOCKET, unix.SO_PEERCRED)
	}); err != nil {
		return "", err
	}
	if sockErr != nil {
		return "", sockErr
	}
	return executableOf(int(cred.Pid))
}

func executableOf(pid int) (string, error) {
	return os.Readlink("/proc/" + strconv.Itoa(pid) + "/exe")
}
