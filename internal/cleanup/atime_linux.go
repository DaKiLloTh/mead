package cleanup

import "syscall"

func atimeSec(st *syscall.Stat_t) int64  { return int64(st.Atim.Sec) }
func atimeNsec(st *syscall.Stat_t) int64 { return int64(st.Atim.Nsec) }
