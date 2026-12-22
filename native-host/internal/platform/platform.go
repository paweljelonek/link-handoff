// Package platform names the operating systems the host supports, using the
// same names as Node.js and the extension (linux, darwin, win32).
package platform

// Platform is a supported operating system.
type Platform string

// Supported platforms.
const (
	Linux   Platform = "linux"
	Darwin  Platform = "darwin"
	Windows Platform = "win32"
)

// FromGOOS maps a Go GOOS value to a supported platform.
func FromGOOS(goos string) (Platform, bool) {
	switch goos {
	case "linux":
		return Linux, true
	case "darwin":
		return Darwin, true
	case "windows":
		return Windows, true
	default:
		return "", false
	}
}
