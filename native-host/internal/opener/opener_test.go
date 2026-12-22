package opener

import (
	"errors"
	"slices"
	"testing"

	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
)

const testURL = "https://example.com/a?b=c&d=e|f^g%25"

func env(values map[string]string) func(string) string {
	return func(name string) string { return values[name] }
}

func TestCommand(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name     string
		platform platform.Platform
		env      map[string]string
		command  string
		args     []string
	}{
		{"linux", platform.Linux, nil, "xdg-open", []string{testURL}},
		{"macOS", platform.Darwin, nil, "/usr/bin/open", []string{testURL}},
		{"windows", platform.Windows, map[string]string{"SystemRoot": `D:\Win`}, `D:\Win\System32\rundll32.exe`, []string{"url.dll,FileProtocolHandler", testURL}},
		{"windows without SystemRoot", platform.Windows, nil, `C:\Windows\System32\rundll32.exe`, []string{"url.dll,FileProtocolHandler", testURL}},
		{"windows relative SystemRoot", platform.Windows, map[string]string{"SystemRoot": `Windows`}, `C:\Windows\System32\rundll32.exe`, []string{"url.dll,FileProtocolHandler", testURL}},
	}
	for _, tt := range tests {
		command, args := Command(tt.platform, testURL, env(tt.env))
		if command != tt.command || !slices.Equal(args, tt.args) {
			t.Errorf("%s: Command() = %q %q, want %q %q", tt.name, command, args, tt.command, tt.args)
		}
	}
}

func TestChildEnvironment(t *testing.T) {
	t.Parallel()
	got := ChildEnvironment([]string{"PATH=/bin", "CHROME_DESKTOP=microsoft-edge.desktop", "chrome_wrapper=/x", "HOME=/h", "WEIRD"})
	if want := []string{"PATH=/bin", "HOME=/h", "WEIRD"}; !slices.Equal(got, want) {
		t.Errorf("ChildEnvironment() = %q, want %q", got, want)
	}
}

type recordingStarter struct {
	name string
	args []string
	env  []string
	err  error
}

func (s *recordingStarter) Start(name string, args, env []string) error {
	s.name, s.args, s.env = name, args, env
	return s.err
}

func TestSystemOpen(t *testing.T) {
	t.Parallel()
	starter := &recordingStarter{}
	system := NewSystem(platform.Linux, []string{"A=1", "CHROME_WRAPPER=x"}, env(nil), starter)
	if err := system.Open(testURL); err != nil {
		t.Fatal(err)
	}
	if starter.name != "xdg-open" || !slices.Equal(starter.args, []string{testURL}) || !slices.Equal(starter.env, []string{"A=1"}) {
		t.Errorf("started %q %q %q", starter.name, starter.args, starter.env)
	}
}

func TestSystemOpenFailure(t *testing.T) {
	t.Parallel()
	cause := errors.New("not found")
	system := NewSystem(platform.Darwin, nil, env(nil), &recordingStarter{err: cause})
	err := system.Open(testURL)
	if err == nil || err.Error() != "Could not start /usr/bin/open: not found" || !errors.Is(err, cause) {
		t.Errorf("Open() error = %v", err)
	}
}

func TestExecStarter(t *testing.T) {
	t.Parallel()
	if err := (ExecStarter{}).Start("link-handoff-no-such-program", nil, nil); err == nil {
		t.Error("starting a missing program succeeded")
	}
}
