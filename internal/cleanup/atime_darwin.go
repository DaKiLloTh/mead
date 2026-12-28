package cleanup

import "syscall"

func atimeSec(st *syscall.Stat_t) int64  { return st.Atimespec.Sec }
func atimeNsec(st *syscall.Stat_t) int64 { return st.Atimespec.Nsec }
