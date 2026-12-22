package cli

import (
	"bytes"
	"errors"
	"strings"
	"testing"

	"github.com/paweljelonek/link-handoff/native-host/internal/install"
	"github.com/paweljelonek/link-handoff/native-host/internal/paths"
	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
)

const (
	extensionID = "ijllemnldlcjjdehfbgepcheidlfendp"
	binary      = "/home/u/.local/share/link-handoff/bin/link-handoff-host"
	manifest    = "/home/u/.config/microsoft-edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json"
	winBinary   = `C:\Users\u\AppData\Local\link-handoff\bin\link-handoff-host.exe`
	winManifest = `C:\Users\u\AppData\Local\link-handoff\manifests\edge\dev.jazzcat.link_handoff.json`
	winKey      = `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\dev.jazzcat.link_handoff`
)

type memoryFS struct {
	files map[string]string
	fail  bool
}

func (f *memoryFS) err() error {
	if f.fail {
		return errors.New("disk full")
	}
	return nil
}

func (f *memoryFS) MkdirAll(string) error { return f.err() }
func (f *memoryFS) ReadText(path string) (string, bool, error) {
	text, ok := f.files[path]
	return text, ok, f.err()
}

func (f *memoryFS) WriteText(path, text string) error {
	f.files[path] = text
	return f.err()
}

func (f *memoryFS) CopyExecutable(_, to string) error {
	f.files[to] = "binary"
	return f.err()
}

func (f *memoryFS) Exists(path string) (bool, error) {
	_, ok := f.files[path]
	return ok, f.err()
}

func (f *memoryFS) Remove(path string) (bool, error) {
	_, ok := f.files[path]
	delete(f.files, path)
	return ok, f.err()
}

type memoryRegistry map[string]string

func (r memoryRegistry) SetDefault(key, value string) error { r[key] = value; return nil }
func (r memoryRegistry) GetDefault(key string) (string, bool, error) {
	value, ok := r[key]
	return value, ok, nil
}

func (r memoryRegistry) DeleteKey(key string) (bool, error) {
	_, ok := r[key]
	delete(r, key)
	return ok, nil
}

type harness struct {
	deps     Dependencies
	fs       *memoryFS
	registry memoryRegistry
	out, err *bytes.Buffer
}

func newHarness(p platform.Platform) *harness {
	h := &harness{fs: &memoryFS{files: map[string]string{}}, registry: memoryRegistry{}, out: &bytes.Buffer{}, err: &bytes.Buffer{}}
	home, executable := "/home/u", "/tmp/link-handoff-host-linux-x64"
	if p == platform.Windows {
		home, executable = `C:\Users\u`, `C:\Downloads\link-handoff-host-win32-x64.exe`
	}
	h.deps = Dependencies{
		Context:             install.Context{Platform: p, Dirs: paths.Dirs{Home: home}, FS: h.fs, Registry: h.registry},
		Version:             "1.2.3",
		ExecutablePath:      executable,
		DefaultExtensionIDs: []string{extensionID},
		Out:                 h.out,
		Err:                 h.err,
	}
	return h
}

func (h *harness) run(t *testing.T, wantCode int, args ...string) {
	t.Helper()
	h.out.Reset()
	h.err.Reset()
	if code := Run(args, h.deps); code != wantCode {
		t.Fatalf("Run(%q) = %d, want %d\nstdout: %s\nstderr: %s", args, code, wantCode, h.out, h.err)
	}
}

func TestVersionAndHelp(t *testing.T) {
	t.Parallel()
	h := newHarness(platform.Linux)
	h.run(t, ExitOK, "--version")
	if h.out.String() != "1.2.3\n" {
		t.Errorf("version = %q", h.out)
	}
	h.run(t, ExitOK, "--help")
	if h.out.String() != usage() || !strings.Contains(usage(), "default: all supported: edge)") {
		t.Errorf("help = %q", h.out)
	}
	h.run(t, ExitUsage)
	if h.out.String() != usage() {
		t.Errorf("no command = %q", h.out)
	}
	h.run(t, ExitOK, "status", "--version")
}

func TestUsageErrors(t *testing.T) {
	t.Parallel()
	tests := []struct {
		args    []string
		message string
	}{
		{[]string{"--bogus"}, "Unknown option '--bogus'\n\n"},
		{[]string{"-x"}, "Unknown option '-x'\n\n"},
		{[]string{"--version=1"}, "Option '--version' does not take an argument\n\n"},
		{[]string{"install", "--browser"}, "Option '--browser <value>' argument missing\n\n"},
		{[]string{"frobnicate"}, "Unknown command: frobnicate\n\n"},
		{[]string{"install", "now"}, "Unknown command: install now\n\n"},
		{[]string{"--", "--help"}, "Unknown command: --help\n\n"},
		{[]string{"-"}, "Unknown command: -\n\n"},
		{[]string{"status", "--browser", "chrome", "--browser=brave"}, "Unsupported browser: chrome, brave\n"},
	}
	for _, tt := range tests {
		h := newHarness(platform.Linux)
		h.run(t, ExitUsage, tt.args...)
		if !strings.HasPrefix(h.err.String(), tt.message) {
			t.Errorf("Run(%q) stderr = %q, want prefix %q", tt.args, h.err, tt.message)
		}
	}
}

func TestInstallStatusUninstallLinux(t *testing.T) {
	t.Parallel()
	h := newHarness(platform.Linux)
	h.run(t, ExitFailure, "status")
	if want := "Executable: " + binary + " (missing)\nMicrosoft Edge: not registered (" + manifest + ")\n"; h.out.String() != want {
		t.Errorf("status =\n%s\nwant\n%s", h.out, want)
	}

	h.run(t, ExitOK, "install")
	want := "Link Handoff native host installed: " + binary + "\n  Microsoft Edge: " + manifest + "\nRestart the browser if it was running.\n"
	if h.out.String() != want {
		t.Errorf("install =\n%s\nwant\n%s", h.out, want)
	}
	h.run(t, ExitOK, "status")
	if want := "Executable: " + binary + " (installed)\nMicrosoft Edge: registered (" + manifest + ")\n"; h.out.String() != want {
		t.Errorf("status =\n%s", h.out)
	}

	h.fs.files[manifest] = `{"path":"/elsewhere"}`
	h.run(t, ExitFailure, "status")
	if !strings.Contains(h.out.String(), "Microsoft Edge: registered for another executable (") {
		t.Errorf("status =\n%s", h.out)
	}

	h.run(t, ExitOK, "update", "--browser", "edge", "--extension-id="+extensionID)
	if !strings.HasPrefix(h.out.String(), "Link Handoff native host updated: "+binary+"\n") {
		t.Errorf("update =\n%s", h.out)
	}

	h.run(t, ExitOK, "uninstall")
	if want := "Link Handoff native host uninstalled.\n  removed " + manifest + "\n  removed " + binary + "\n"; h.out.String() != want {
		t.Errorf("uninstall =\n%s\nwant\n%s", h.out, want)
	}
	h.run(t, ExitFailure, "update")
	if want := "Link Handoff is not installed (" + binary + " not found). Use \"install\".\n"; h.err.String() != want {
		t.Errorf("update stderr = %q", h.err)
	}
}

func TestWindows(t *testing.T) {
	t.Parallel()
	h := newHarness(platform.Windows)
	h.run(t, ExitOK, "install")
	if want := "Link Handoff native host installed: " + winBinary + "\n  Microsoft Edge: " + winKey + "\nRestart the browser if it was running.\n"; h.out.String() != want {
		t.Errorf("install =\n%s", h.out)
	}
	h.run(t, ExitOK, "status")
	if want := "Executable: " + winBinary + " (installed)\nMicrosoft Edge: registered (" + winManifest + ")\n  " + winKey + " = " + winManifest + "\n"; h.out.String() != want {
		t.Errorf("status =\n%s\nwant\n%s", h.out, want)
	}
	delete(h.registry, winKey)
	h.run(t, ExitOK, "status")
	if !strings.HasSuffix(h.out.String(), "  "+winKey+" = (missing)\n") {
		t.Errorf("status =\n%s", h.out)
	}

	h.deps.ExecutablePath = winBinary
	h.run(t, ExitOK, "uninstall")
	want := "Link Handoff native host uninstalled.\n  removed " + winManifest + "\n  " + winBinary + " is running; delete it after this command ends.\n"
	if h.out.String() != want {
		t.Errorf("uninstall =\n%s\nwant\n%s", h.out, want)
	}
}

func TestFailures(t *testing.T) {
	t.Parallel()
	h := newHarness(platform.Linux)
	h.run(t, ExitFailure, "install", "--extension-id", "nope")
	if h.err.String() != "Cannot build the host manifest: invalid extension id: nope\n" {
		t.Errorf("stderr = %q", h.err)
	}
	h.fs.fail = true
	for _, command := range []string{"install", "status", "uninstall"} {
		h.run(t, ExitFailure, command)
		if h.err.String() != "Installation failed: disk full\n" {
			t.Errorf("%s stderr = %q", command, h.err)
		}
	}
}
