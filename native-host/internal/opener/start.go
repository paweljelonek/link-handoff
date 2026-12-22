package opener

import (
	"errors"
	"os/exec"
)

// ExecStarter starts programs with os/exec: no shell, standard streams
// connected to the null device, detached from the host (see sysProcAttr).
type ExecStarter struct{}

// Start starts the program and releases it without waiting.
func (ExecStarter) Start(name string, args, env []string) error {
	cmd := exec.Command(name, args...) //nolint:gosec // fixed opener program; the URL is a validated single argument
	cmd.Env = env
	cmd.SysProcAttr = sysProcAttr()
	if err := cmd.Start(); err != nil {
		return err
	}
	if err := cmd.Process.Release(); err != nil {
		return errors.Join(errors.New("release opener process"), err)
	}
	return nil
}
