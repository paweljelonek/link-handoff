// Command link-handoff-host is the Link Handoff native messaging host and its installer.
//
// Browsers start it with the caller's origin (chrome-extension://<id>/) as
// the first argument; Edge on Windows adds --parent-window=<n>, which is
// ignored. Any other arguments are installer commands.
package main

import (
	"fmt"
	"os"
	"runtime"
	"strings"
	"time"

	"github.com/paweljelonek/link-handoff/native-host/internal/buildinfo"
	"github.com/paweljelonek/link-handoff/native-host/internal/cli"
	"github.com/paweljelonek/link-handoff/native-host/internal/host"
	"github.com/paweljelonek/link-handoff/native-host/internal/install"
	"github.com/paweljelonek/link-handoff/native-host/internal/logging"
	"github.com/paweljelonek/link-handoff/native-host/internal/opener"
	"github.com/paweljelonek/link-handoff/native-host/internal/paths"
	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
	"github.com/paweljelonek/link-handoff/native-host/internal/protocol"
)

const (
	exitOK                  = 0
	exitFailure             = 1
	exitUnsupportedPlatform = 69
	browserOriginPrefix     = "chrome-extension://"
)

func main() {
	os.Exit(run(os.Args[1:]))
}

func run(args []string) int {
	current, supported := platform.FromGOOS(runtime.GOOS)
	if !supported {
		fmt.Fprintf(os.Stderr, "%s does not support %s\n", paths.ProductName, runtime.GOOS)
		return exitUnsupportedPlatform
	}
	dirs, err := userDirectories()
	if err != nil {
		fmt.Fprintf(os.Stderr, "%s: %v\n", paths.ProductName, err)
		return exitFailure
	}
	if len(args) > 0 && strings.HasPrefix(args[0], browserOriginPrefix) {
		return runHost(current, dirs)
	}
	executable, err := os.Executable()
	if err != nil {
		fmt.Fprintf(os.Stderr, "%s: cannot find the running executable: %v\n", paths.ProductName, err)
		return exitFailure
	}
	return cli.Run(args, cli.Dependencies{
		Context: install.Context{
			Platform: current,
			Dirs:     dirs,
			FS:       install.OSFileSystem{},
			Registry: install.SystemRegistry(),
		},
		Version:             buildinfo.Version(),
		ExecutablePath:      executable,
		DefaultExtensionIDs: buildinfo.ExtensionIDs(),
		Out:                 os.Stdout,
		Err:                 os.Stderr,
	})
}

func runHost(current platform.Platform, dirs paths.Dirs) int {
	logger := logging.New(logging.OSFileSystem{}, current, paths.InstallLayout(current, dirs).LogDir,
		time.Now, func(message string) { fmt.Fprint(os.Stderr, message) })
	deps := host.Dependencies{
		Opener: urlOpener(current),
		Logger: logger,
		Info: protocol.HostInfo{
			Version:  buildinfo.Version(),
			Platform: string(current),
			Protocol: protocol.Supported,
		},
	}
	// Return right after the answer: the browser keeps stdin open while it waits.
	if _, err := host.Run(os.Stdin, os.Stdout, deps); err != nil {
		fmt.Fprintf(os.Stderr, "%s: %v\n", paths.ProductName, err)
		return exitFailure
	}
	return exitOK
}

func urlOpener(current platform.Platform) host.URLOpener {
	if testOpener, ok := opener.FromTestEnvironment(os.Getenv); ok {
		return testOpener
	}
	return opener.NewSystem(current, os.Environ(), os.Getenv, opener.ExecStarter{})
}

func userDirectories() (paths.Dirs, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return paths.Dirs{}, fmt.Errorf("cannot find the home directory: %w", err)
	}
	return paths.Dirs{
		Home:          home,
		XDGConfigHome: os.Getenv("XDG_CONFIG_HOME"),
		XDGDataHome:   os.Getenv("XDG_DATA_HOME"),
		XDGStateHome:  os.Getenv("XDG_STATE_HOME"),
		LocalAppData:  os.Getenv("LOCALAPPDATA"),
	}, nil
}
