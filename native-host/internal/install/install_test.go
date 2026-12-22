package install

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/paweljelonek/link-handoff/native-host/internal/paths"
	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
)

const (
	extensionID     = "ijllemnldlcjjdehfbgepcheidlfendp"
	linuxBinary     = "/home/u/.local/share/link-handoff/bin/link-handoff-host"
	linuxManifest   = "/home/u/.config/microsoft-edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json"
	windowsBinary   = `C:\Users\u\AppData\Local\link-handoff\bin\link-handoff-host.exe`
	windowsManifest = `C:\Users\u\AppData\Local\link-handoff\manifests\edge\dev.jazzcat.link_handoff.json`
	windowsKey      = `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\dev.jazzcat.link_handoff`
)

var edge, _ = paths.FindBrowser("edge")

func linuxContext() (Context, *memoryFS) {
	fs := newMemoryFS()
	return Context{Platform: platform.Linux, Dirs: paths.Dirs{Home: "/home/u"}, FS: fs, Registry: newMemoryRegistry()}, fs
}

func windowsContext() (Context, *memoryFS, *memoryRegistry) {
	fs, registry := newMemoryFS(), newMemoryRegistry()
	return Context{Platform: platform.Windows, Dirs: paths.Dirs{Home: `C:\Users\u`}, FS: fs, Registry: registry}, fs, registry
}

func options(source string) Options {
	return Options{SourceBinary: source, Browsers: []paths.Browser{edge}, ExtensionIDs: []string{extensionID}}
}

const wantManifest = `{
  "name": "dev.jazzcat.link_handoff",
  "description": "Link Handoff: opens links in the default browser",
  "path": "` + linuxBinary + `",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://` + extensionID + `/"
  ]
}
`

func TestInstallLinux(t *testing.T) {
	t.Parallel()
	ctx, fs := linuxContext()
	report, err := Install(options("/tmp/download/link-handoff-host-linux-x64"), ctx)
	if err != nil {
		t.Fatal(err)
	}
	if report.BinaryPath != linuxBinary || len(report.Registrations) != 1 ||
		report.Registrations[0].ManifestPath != linuxManifest || report.Registrations[0].RegistryKey != "" {
		t.Errorf("report = %+v", report)
	}
	if fs.files[linuxBinary] != "binary from /tmp/download/link-handoff-host-linux-x64" {
		t.Errorf("binary = %q", fs.files[linuxBinary])
	}
	if got := fs.files[linuxManifest]; got != wantManifest {
		t.Errorf("manifest =\n%s\nwant\n%s", got, wantManifest)
	}
	wantDirs := []string{"/home/u/.local/share/link-handoff/bin", "/home/u/.config/microsoft-edge/NativeMessagingHosts"}
	if !slices.Equal(fs.dirs, wantDirs) {
		t.Errorf("dirs = %q", fs.dirs)
	}
}

func TestInstallFromTheInstalledCopyDoesNotCopy(t *testing.T) {
	t.Parallel()
	ctx, fs := linuxContext()
	fs.files[linuxBinary] = "installed"
	if _, err := Install(options(linuxBinary), ctx); err != nil {
		t.Fatal(err)
	}
	if fs.files[linuxBinary] != "installed" {
		t.Errorf("binary = %q", fs.files[linuxBinary])
	}
}

func TestInstallWindowsRegistersTheManifest(t *testing.T) {
	t.Parallel()
	ctx, fs, registry := windowsContext()
	report, err := Install(options(`C:\Downloads\host.exe`), ctx)
	if err != nil {
		t.Fatal(err)
	}
	if report.BinaryPath != windowsBinary || report.Registrations[0].RegistryKey != windowsKey {
		t.Errorf("report = %+v", report)
	}
	if registry.values[windowsKey] != windowsManifest {
		t.Errorf("registry = %q", registry.values)
	}
	if !strings.Contains(fs.files[windowsManifest], `"path": "C:\\Users\\u\\AppData\\Local\\link-handoff\\bin\\link-handoff-host.exe"`) {
		t.Errorf("manifest = %s", fs.files[windowsManifest])
	}
}

func TestInstallManifestErrors(t *testing.T) {
	t.Parallel()
	ctx, fs := linuxContext()
	for ids, want := range map[string]string{
		"":      "Cannot build the host manifest: no extension id given",
		"bad!":  "Cannot build the host manifest: invalid extension id: bad!",
		"a,bad": "Cannot build the host manifest: invalid extension id: a",
	} {
		opts := options("/tmp/x")
		opts.ExtensionIDs = nil
		if ids != "" {
			opts.ExtensionIDs = strings.Split(ids, ",")
		}
		if _, err := Install(opts, ctx); err == nil || err.Error() != want {
			t.Errorf("Install(%q) error = %v, want %q", ids, err, want)
		}
	}
	if len(fs.files) != 0 {
		t.Errorf("files written: %q", fs.paths())
	}
}

func TestInstallIOFailures(t *testing.T) {
	t.Parallel()
	for _, operation := range []string{"mkdir", "copy", "write", "set"} {
		ctx, fs, registry := windowsContext()
		fs.failOn, registry.failOn = operation, operation
		_, err := Install(options(`C:\Downloads\host.exe`), ctx)
		if err == nil || err.Error() != "Installation failed: injected failure" || !errors.Is(err, errInjected) {
			t.Errorf("%s: error = %v", operation, err)
		}
	}
}

func TestUpdate(t *testing.T) {
	t.Parallel()
	ctx, fs := linuxContext()
	_, err := Update(options("/tmp/x"), ctx)
	var notInstalled *NotInstalledError
	if !errors.As(err, &notInstalled) || !errors.Is(err, ErrNotInstalled) ||
		err.Error() != `Link Handoff is not installed (`+linuxBinary+` not found). Use "install".` {
		t.Errorf("Update() error = %v", err)
	}
	fs.files[linuxBinary] = "old"
	if _, err := Update(options("/tmp/x"), ctx); err != nil || fs.files[linuxBinary] != "binary from /tmp/x" {
		t.Errorf("Update() = %v, binary %q", err, fs.files[linuxBinary])
	}
	fs.failOn = "exists"
	if _, err := Update(options("/tmp/x"), ctx); !errors.Is(err, errInjected) {
		t.Errorf("Update() error = %v", err)
	}
}

func TestUninstall(t *testing.T) {
	t.Parallel()
	ctx, fs, registry := windowsContext()
	if _, err := Install(options(`C:\Downloads\host.exe`), ctx); err != nil {
		t.Fatal(err)
	}
	report, err := Uninstall([]paths.Browser{edge}, `C:\Downloads\host.exe`, ctx)
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{windowsKey, windowsManifest, windowsBinary}; !slices.Equal(report.Removed, want) || report.BinaryLeftInPlace != "" {
		t.Errorf("report = %+v", report)
	}
	if len(fs.files) != 0 || len(registry.values) != 0 {
		t.Errorf("left %q %q", fs.paths(), registry.values)
	}
	report, err = Uninstall([]paths.Browser{edge}, `C:\Downloads\host.exe`, ctx)
	if err != nil || len(report.Removed) != 0 {
		t.Errorf("second Uninstall() = %+v, %v", report, err)
	}
}

func TestUninstallRunningBinaryOnWindows(t *testing.T) {
	t.Parallel()
	ctx, fs, _ := windowsContext()
	if _, err := Install(options(`C:\Downloads\host.exe`), ctx); err != nil {
		t.Fatal(err)
	}
	report, err := Uninstall([]paths.Browser{edge}, windowsBinary, ctx)
	if err != nil || report.BinaryLeftInPlace != windowsBinary || fs.files[windowsBinary] == "" {
		t.Errorf("report = %+v, %v", report, err)
	}
}

func TestUninstallRunningBinaryOnLinux(t *testing.T) {
	t.Parallel()
	ctx, fs := linuxContext()
	fs.files[linuxBinary] = "installed"
	report, err := Uninstall([]paths.Browser{edge}, linuxBinary, ctx)
	if err != nil || !slices.Equal(report.Removed, []string{linuxBinary}) {
		t.Errorf("report = %+v, %v", report, err)
	}
}

func TestUninstallFailures(t *testing.T) {
	t.Parallel()
	for _, operation := range []string{"delete", "remove"} {
		ctx, fs, registry := windowsContext()
		fs.failOn, registry.failOn = operation, operation
		if _, err := Uninstall([]paths.Browser{edge}, "x", ctx); !errors.Is(err, errInjected) {
			t.Errorf("%s: error = %v", operation, err)
		}
	}
	// The binary removal fails after the manifests are gone.
	ctx, fs := linuxContext()
	fs.files[linuxBinary] = "installed"
	failing := &failingRemove{memoryFS: fs, failPath: linuxBinary}
	ctx.FS = failing
	if _, err := Uninstall([]paths.Browser{edge}, "x", ctx); !errors.Is(err, errInjected) {
		t.Errorf("error = %v", err)
	}
}

type failingRemove struct {
	*memoryFS
	failPath string
}

func (f *failingRemove) Remove(path string) (bool, error) {
	if path == f.failPath {
		return false, errInjected
	}
	return f.memoryFS.Remove(path)
}

func TestStatus(t *testing.T) {
	t.Parallel()
	ctx, fs, registry := windowsContext()
	report, err := Status([]paths.Browser{edge}, ctx)
	if err != nil {
		t.Fatal(err)
	}
	if report.BinaryInstalled || report.Browsers[0].ManifestInstalled || report.Browsers[0].RegistryValueSet {
		t.Errorf("empty status = %+v", report)
	}
	if _, installErr := Install(options(`C:\Downloads\host.exe`), ctx); installErr != nil {
		t.Fatal(installErr)
	}
	report, err = Status([]paths.Browser{edge}, ctx)
	browser := report.Browsers[0]
	if err != nil || !report.BinaryInstalled || !browser.ManifestPointsToBinary ||
		browser.RegistryValue != windowsManifest || !browser.RegistryValueSet {
		t.Errorf("installed status = %+v, %v", report, err)
	}
	for text, points := range map[string]bool{
		`{"path":"C:\\other.exe"}`: false,
		`{"path":42}`:              false,
		`not json`:                 false,
	} {
		fs.files[windowsManifest] = text
		report, _ := Status([]paths.Browser{edge}, ctx)
		if got := report.Browsers[0]; !got.ManifestInstalled || got.ManifestPointsToBinary != points {
			t.Errorf("manifest %s: %+v", text, got)
		}
	}
	for _, operation := range []string{"read", "exists", "get"} {
		fs.failOn, registry.failOn = operation, operation
		if _, err := Status([]paths.Browser{edge}, ctx); !errors.Is(err, errInjected) {
			t.Errorf("%s: error = %v", operation, err)
		}
	}
}
