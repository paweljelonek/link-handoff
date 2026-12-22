// Package paths knows where the host is installed, where it logs and where
// each browser looks for its manifest. It mirrors browsers.ts in the
// extension's core package; testdata/install-layout.json keeps both in step.
package paths

import (
	"regexp"
	"strings"

	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
)

// Names shared with the extension.
const (
	NativeHostName        = "dev.jazzcat.link_handoff"
	NativeHostDescription = "Link Handoff: opens links in the default browser"
	AppDirName            = "link-handoff"
	BinaryBaseName        = "link-handoff-host"
	ProductName           = "Link Handoff"
)

const (
	nativeMessagingHostsDir = "NativeMessagingHosts"
	windowsUserHive         = "HKCU"
)

// Browser describes where a Chromium-based browser looks for per-user
// native messaging hosts. Adding a browser means adding an entry to Browsers.
type Browser struct {
	ID   string
	Name string
	// LinuxConfigDir is the directory under $XDG_CONFIG_HOME (default ~/.config).
	LinuxConfigDir string
	// DarwinAppSupportDir is the directory under ~/Library/Application Support.
	DarwinAppSupportDir string
	// WindowsRegistryKey is the key under HKEY_CURRENT_USER that holds NativeMessagingHosts.
	WindowsRegistryKey string
}

// Browsers lists the supported browsers, in the order they are reported.
var Browsers = []Browser{
	{
		ID:                  "edge",
		Name:                "Microsoft Edge",
		LinuxConfigDir:      "microsoft-edge",
		DarwinAppSupportDir: "Microsoft Edge",
		WindowsRegistryKey:  `Software\Microsoft\Edge`,
	},
}

// FindBrowser returns the browser with the given id.
func FindBrowser(id string) (Browser, bool) {
	for _, browser := range Browsers {
		if browser.ID == id {
			return browser, true
		}
	}
	return Browser{}, false
}

// BrowserIDs returns the ids of all supported browsers.
func BrowserIDs() []string {
	ids := make([]string, 0, len(Browsers))
	for _, browser := range Browsers {
		ids = append(ids, browser.ID)
	}
	return ids
}

// Dirs are the current user's directories as the operating system reports
// them. XDG and LOCALAPPDATA values are used only when they are absolute.
type Dirs struct {
	Home          string
	XDGConfigHome string
	XDGDataHome   string
	XDGStateHome  string
	LocalAppData  string
}

// Separator is the path separator of a platform.
func Separator(p platform.Platform) string {
	if p == platform.Windows {
		return `\`
	}
	return "/"
}

// Join joins segments with the platform separator without cleaning anything,
// exactly like joinPath in the extension.
func Join(p platform.Platform, segments ...string) string {
	return strings.Join(segments, Separator(p))
}

// Dir returns everything before the last separator.
func Dir(p platform.Platform, path string) string {
	index := strings.LastIndex(path, Separator(p))
	if index < 0 {
		return ""
	}
	return path[:index]
}

var windowsAbsolute = regexp.MustCompile(`^[A-Za-z]:\\`)

// IsAbsoluteWindowsPath tells whether a path starts with a drive letter and a backslash.
func IsAbsoluteWindowsPath(path string) bool {
	return windowsAbsolute.MatchString(path)
}

func isAbsolute(p platform.Platform, path string) bool {
	if path == "" {
		return false
	}
	if p == platform.Windows {
		return IsAbsoluteWindowsPath(path)
	}
	return strings.HasPrefix(path, "/")
}

func xdgDir(dirs Dirs, value string, fallback ...string) string {
	if isAbsolute(platform.Linux, value) {
		return value
	}
	return Join(platform.Linux, append([]string{dirs.Home}, fallback...)...)
}

func windowsLocalAppData(dirs Dirs) string {
	if isAbsolute(platform.Windows, dirs.LocalAppData) {
		return dirs.LocalAppData
	}
	return Join(platform.Windows, dirs.Home, "AppData", "Local")
}

// Layout is where the installed host keeps its files.
type Layout struct {
	InstallDir string
	BinaryPath string
	LogDir     string
}

// InstallLayout returns the per-user install locations on a platform.
func InstallLayout(p platform.Platform, dirs Dirs) Layout {
	switch p {
	case platform.Darwin:
		installDir := Join(p, dirs.Home, "Library", "Application Support", AppDirName)
		return Layout{
			InstallDir: installDir,
			BinaryPath: Join(p, installDir, "bin", BinaryBaseName),
			LogDir:     Join(p, dirs.Home, "Library", "Logs", AppDirName),
		}
	case platform.Windows:
		installDir := Join(p, windowsLocalAppData(dirs), AppDirName)
		return Layout{
			InstallDir: installDir,
			BinaryPath: Join(p, installDir, "bin", BinaryBaseName+".exe"),
			LogDir:     Join(p, installDir, "logs"),
		}
	default:
		installDir := Join(p, xdgDir(dirs, dirs.XDGDataHome, ".local", "share"), AppDirName)
		return Layout{
			InstallDir: installDir,
			BinaryPath: Join(p, installDir, "bin", BinaryBaseName),
			LogDir:     Join(p, xdgDir(dirs, dirs.XDGStateHome, ".local", "state"), AppDirName),
		}
	}
}

// Registration is how a browser finds the host manifest: a file in a
// well-known directory, or on Windows a registry key pointing at the file.
type Registration struct {
	ManifestPath string
	// RegistryKey is empty when the browser discovers the file itself.
	RegistryKey string
}

// HostRegistration returns where a browser looks for the host on a platform.
func HostRegistration(browser Browser, p platform.Platform, dirs Dirs) Registration {
	manifestFile := NativeHostName + ".json"
	switch p {
	case platform.Darwin:
		return Registration{ManifestPath: Join(p, dirs.Home, "Library", "Application Support",
			browser.DarwinAppSupportDir, nativeMessagingHostsDir, manifestFile)}
	case platform.Windows:
		return Registration{
			ManifestPath: Join(p, InstallLayout(p, dirs).InstallDir, "manifests", browser.ID, manifestFile),
			RegistryKey: Join(p, windowsUserHive, browser.WindowsRegistryKey,
				nativeMessagingHostsDir, NativeHostName),
		}
	default:
		return Registration{ManifestPath: Join(p, xdgDir(dirs, dirs.XDGConfigHome, ".config"),
			browser.LinuxConfigDir, nativeMessagingHostsDir, manifestFile)}
	}
}
