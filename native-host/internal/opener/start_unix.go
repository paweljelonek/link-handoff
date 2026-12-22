//go:build !windows

package opener

import "syscall"

// sysProcAttr starts the opener in a new session, so it survives the host
// and does not receive signals meant for it.
func sysProcAttr() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{Setsid: true}
}
