// Package opener opens a validated URL with the operating system's default
// handler, without a shell.
package opener

import (
	"strings"

	"github.com/paweljelonek/link-handoff/native-host/internal/paths"
	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
)

const (
	macOSOpen          = "/usr/bin/open"
	linuxOpen          = "xdg-open"
	defaultWindowsRoot = `C:\Windows`
)

// browserOnlyVariables are set by the browser's launcher for itself. Passed
// on, they can make another browser believe it was started as this one.
var browserOnlyVariables = []string{"CHROME_DESKTOP", "CHROME_WRAPPER"}

// Command returns the program and arguments that open url in the default browser:
//
//   - Linux: xdg-open <url>. Its location differs between distributions, so
//     it is looked up in PATH; Go never runs programs from the current directory.
//   - macOS: /usr/bin/open <url>.
//   - Windows: rundll32.exe url.dll,FileProtocolHandler <url>, which calls
//     ShellExecute for the URL's protocol. Unlike cmd /c start it does not
//     interpret &, |, ^ or %.
//
// The URL contains no spaces or quotes, so it stays one argument everywhere.
func Command(p platform.Platform, url string, getenv func(string) string) (string, []string) {
	switch p {
	case platform.Darwin:
		return macOSOpen, []string{url}
	case platform.Windows:
		root := getenv("SystemRoot")
		if !paths.IsAbsoluteWindowsPath(root) {
			root = defaultWindowsRoot
		}
		return root + `\System32\rundll32.exe`, []string{"url.dll,FileProtocolHandler", url}
	default:
		return linuxOpen, []string{url}
	}
}

// ChildEnvironment is the opener's environment: inherited, minus the
// browser-specific variables.
func ChildEnvironment(environ []string) []string {
	result := make([]string, 0, len(environ))
	for _, entry := range environ {
		name, _, _ := strings.Cut(entry, "=")
		if !isBrowserOnly(name) {
			result = append(result, entry)
		}
	}
	return result
}

func isBrowserOnly(name string) bool {
	for _, variable := range browserOnlyVariables {
		if strings.EqualFold(name, variable) {
			return true
		}
	}
	return false
}

// Starter starts a program detached from the host and does not wait for it.
type Starter interface {
	Start(name string, args, env []string) error
}

// System opens URLs with the platform's opener.
type System struct {
	platform platform.Platform
	environ  []string
	getenv   func(string) string
	starter  Starter
}

// NewSystem creates an opener for a platform with the host's environment.
func NewSystem(p platform.Platform, environ []string, getenv func(string) string, starter Starter) *System {
	return &System{platform: p, environ: environ, getenv: getenv, starter: starter}
}

// OpenError reports that the opener could not be started.
type OpenError struct {
	Command string
	Err     error
}

func (e *OpenError) Error() string {
	return "Could not start " + e.Command + ": " + e.Err.Error()
}

func (e *OpenError) Unwrap() error {
	return e.Err
}

// Open starts the opener and reports success as soon as it has started. It
// does not wait for the opener to exit: xdg-open may block until the browser
// it started is closed.
func (s *System) Open(url string) error {
	name, args := Command(s.platform, url, s.getenv)
	if err := s.starter.Start(name, args, ChildEnvironment(s.environ)); err != nil {
		return &OpenError{Command: name, Err: err}
	}
	return nil
}
