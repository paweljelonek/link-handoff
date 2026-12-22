//go:build !windows

package opener

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestExecStarterRunsDetached(t *testing.T) {
	t.Parallel()
	marker := filepath.Join(t.TempDir(), "started")
	if err := (ExecStarter{}).Start("/bin/sh", []string{"-c", `touch "$0"`, marker}, nil); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		if _, err := os.Stat(marker); err == nil {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the started program did not run")
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestSysProcAttrStartsANewSession(t *testing.T) {
	t.Parallel()
	if !sysProcAttr().Setsid {
		t.Error("Setsid is not set")
	}
}
