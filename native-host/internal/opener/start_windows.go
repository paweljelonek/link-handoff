//go:build windows

package opener

import "syscall"

// detachedProcess is DETACHED_PROCESS: no console is attached to the opener.
const detachedProcess = 0x00000008

// sysProcAttr starts the opener without a window and detached from the host.
func sysProcAttr() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: detachedProcess | syscall.CREATE_NEW_PROCESS_GROUP,
	}
}
