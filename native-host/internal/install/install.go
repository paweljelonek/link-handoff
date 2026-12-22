// Package install installs the host for the current user: it copies the
// executable to the per-user install directory and registers it with each
// browser. Nothing needs administrator rights.
package install

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/paweljelonek/link-handoff/native-host/internal/paths"
	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
)

// FileSystem holds the file operations the installer needs.
type FileSystem interface {
	MkdirAll(dir string) error
	// ReadText returns a file's content; ok is false when it does not exist.
	ReadText(path string) (text string, ok bool, err error)
	WriteText(path, text string) error
	// CopyExecutable copies a file and makes the copy executable. Copying a
	// file onto itself does nothing.
	CopyExecutable(from, to string) error
	Exists(path string) (bool, error)
	// Remove deletes a file; it returns false when the file did not exist.
	Remove(path string) (bool, error)
}

// Registry edits default values of keys under HKEY_CURRENT_USER (Windows only).
type Registry interface {
	SetDefault(key, value string) error
	// GetDefault returns a key's default value; ok is false when it is missing.
	GetDefault(key string) (value string, ok bool, err error)
	// DeleteKey deletes a key; it returns false when the key did not exist.
	DeleteKey(key string) (bool, error)
}

// Context is the environment the installer works in.
type Context struct {
	Platform platform.Platform
	Dirs     paths.Dirs
	FS       FileSystem
	Registry Registry
}

// ErrNotInstalled is returned by Update when there is no installation.
var ErrNotInstalled = errors.New("not installed")

// NotInstalledError tells where the installed executable was expected.
type NotInstalledError struct {
	BinaryPath string
}

func (e *NotInstalledError) Error() string {
	return paths.ProductName + " is not installed (" + e.BinaryPath + " not found). Use \"install\"."
}

func (e *NotInstalledError) Unwrap() error {
	return ErrNotInstalled
}

// Registration is one browser's registration.
type Registration struct {
	Browser      paths.Browser
	ManifestPath string
	// RegistryKey is empty where browsers find the manifest file themselves.
	RegistryKey string
}

// Report describes a completed install or update.
type Report struct {
	BinaryPath    string
	Registrations []Registration
}

// Options select what to install.
type Options struct {
	// SourceBinary is the executable to install, normally the running one.
	SourceBinary string
	Browsers     []paths.Browser
	ExtensionIDs []string
}

const manifestIndent = "  "

func registrationFor(browser paths.Browser, ctx Context) Registration {
	registration := paths.HostRegistration(browser, ctx.Platform, ctx.Dirs)
	return Registration{
		Browser:      browser,
		ManifestPath: registration.ManifestPath,
		RegistryKey:  registration.RegistryKey,
	}
}

func manifestText(binaryPath string, extensionIDs []string) (string, error) {
	manifest, err := paths.BuildManifest(binaryPath, extensionIDs)
	if err != nil {
		return "", fmt.Errorf("Cannot build the host manifest: %w", err) //nolint:staticcheck // shown to the user as a sentence
	}
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	encoder.SetIndent("", manifestIndent)
	if err := encoder.Encode(manifest); err != nil {
		return "", fmt.Errorf("encode manifest: %w", err)
	}
	return buffer.String(), nil
}

func ioFailed(err error) error {
	return fmt.Errorf("Installation failed: %w", err) //nolint:staticcheck // shown to the user as a sentence
}

// Install copies the executable and registers it with each browser. Running
// it again overwrites the previous installation.
func Install(options Options, ctx Context) (Report, error) {
	binaryPath := paths.InstallLayout(ctx.Platform, ctx.Dirs).BinaryPath
	text, err := manifestText(binaryPath, options.ExtensionIDs)
	if err != nil {
		return Report{}, err
	}
	registrations := make([]Registration, 0, len(options.Browsers))
	for _, browser := range options.Browsers {
		registrations = append(registrations, registrationFor(browser, ctx))
	}

	if options.SourceBinary != binaryPath {
		if err := ctx.FS.MkdirAll(paths.Dir(ctx.Platform, binaryPath)); err != nil {
			return Report{}, ioFailed(err)
		}
		if err := ctx.FS.CopyExecutable(options.SourceBinary, binaryPath); err != nil {
			return Report{}, ioFailed(err)
		}
	}
	for _, registration := range registrations {
		if err := ctx.FS.MkdirAll(paths.Dir(ctx.Platform, registration.ManifestPath)); err != nil {
			return Report{}, ioFailed(err)
		}
		if err := ctx.FS.WriteText(registration.ManifestPath, text); err != nil {
			return Report{}, ioFailed(err)
		}
		if registration.RegistryKey != "" {
			if err := ctx.Registry.SetDefault(registration.RegistryKey, registration.ManifestPath); err != nil {
				return Report{}, ioFailed(err)
			}
		}
	}
	return Report{BinaryPath: binaryPath, Registrations: registrations}, nil
}

// Update is Install, but only when the host is already installed.
func Update(options Options, ctx Context) (Report, error) {
	binaryPath := paths.InstallLayout(ctx.Platform, ctx.Dirs).BinaryPath
	installed, err := ctx.FS.Exists(binaryPath)
	if err != nil {
		return Report{}, ioFailed(err)
	}
	if !installed {
		return Report{}, &NotInstalledError{BinaryPath: binaryPath}
	}
	return Install(options, ctx)
}

// UninstallReport lists what was removed.
type UninstallReport struct {
	Removed []string
	// BinaryLeftInPlace is set when the running executable is the installed
	// one and Windows keeps it locked.
	BinaryLeftInPlace string
}

// Uninstall removes the registrations and the installed executable. Logs are kept.
func Uninstall(browsers []paths.Browser, runningBinary string, ctx Context) (UninstallReport, error) {
	binaryPath := paths.InstallLayout(ctx.Platform, ctx.Dirs).BinaryPath
	report := UninstallReport{Removed: []string{}}
	for _, browser := range browsers {
		registration := registrationFor(browser, ctx)
		if registration.RegistryKey != "" {
			deleted, err := ctx.Registry.DeleteKey(registration.RegistryKey)
			if err != nil {
				return UninstallReport{}, ioFailed(err)
			}
			if deleted {
				report.Removed = append(report.Removed, registration.RegistryKey)
			}
		}
		removed, err := ctx.FS.Remove(registration.ManifestPath)
		if err != nil {
			return UninstallReport{}, ioFailed(err)
		}
		if removed {
			report.Removed = append(report.Removed, registration.ManifestPath)
		}
	}
	// Windows cannot delete a running executable.
	if ctx.Platform == platform.Windows && runningBinary == binaryPath {
		report.BinaryLeftInPlace = binaryPath
		return report, nil
	}
	removed, err := ctx.FS.Remove(binaryPath)
	if err != nil {
		return UninstallReport{}, ioFailed(err)
	}
	if removed {
		report.Removed = append(report.Removed, binaryPath)
	}
	return report, nil
}

// BrowserStatus is one browser's registration state.
type BrowserStatus struct {
	Registration
	ManifestInstalled bool
	// ManifestPointsToBinary tells whether the manifest names the installed executable.
	ManifestPointsToBinary bool
	// RegistryValue is the key's value on Windows; RegistryValueSet is false when it is missing.
	RegistryValue    string
	RegistryValueSet bool
}

// StatusReport describes the installation.
type StatusReport struct {
	BinaryPath      string
	BinaryInstalled bool
	Browsers        []BrowserStatus
}

func manifestPath(text string) string {
	var manifest struct {
		Path any `json:"path"`
	}
	if err := json.Unmarshal([]byte(text), &manifest); err != nil {
		return ""
	}
	path, _ := manifest.Path.(string)
	return path
}

// Status reports where the host is installed and registered.
func Status(browsers []paths.Browser, ctx Context) (StatusReport, error) {
	binaryPath := paths.InstallLayout(ctx.Platform, ctx.Dirs).BinaryPath
	report := StatusReport{BinaryPath: binaryPath, Browsers: []BrowserStatus{}}
	for _, browser := range browsers {
		registration := registrationFor(browser, ctx)
		text, exists, err := ctx.FS.ReadText(registration.ManifestPath)
		if err != nil {
			return StatusReport{}, ioFailed(err)
		}
		status := BrowserStatus{
			Registration:           registration,
			ManifestInstalled:      exists,
			ManifestPointsToBinary: exists && manifestPath(text) == binaryPath,
		}
		if registration.RegistryKey != "" {
			value, ok, err := ctx.Registry.GetDefault(registration.RegistryKey)
			if err != nil {
				return StatusReport{}, ioFailed(err)
			}
			status.RegistryValue, status.RegistryValueSet = value, ok
		}
		report.Browsers = append(report.Browsers, status)
	}
	installed, err := ctx.FS.Exists(binaryPath)
	if err != nil {
		return StatusReport{}, ioFailed(err)
	}
	report.BinaryInstalled = installed
	return report, nil
}
