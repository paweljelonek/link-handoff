package main

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
)

const (
	origin       = "chrome-extension://ijllemnldlcjjdehfbgepcheidlfendp/"
	testVersion  = "9.9.9-test"
	buildInfoPkg = "github.com/paweljelonek/link-handoff/native-host/internal/buildinfo"
	exchangeWait = 30 * time.Second
)

// exchangesFile is the golden set shared with the extension repository's tests.
var exchangesFile = filepath.Join("..", "..", "..", "testdata", "host-exchanges.json")

var testBinary, releaseBinary string

func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "link-handoff-host-test-")
	if err != nil {
		panic(err) //nolint:forbidigo // test setup
	}
	testBinary = filepath.Join(dir, "host-test"+exeSuffix())
	releaseBinary = filepath.Join(dir, "host-release"+exeSuffix())
	ldflags := "-X " + buildInfoPkg + ".version=" + testVersion +
		" -X " + buildInfoPkg + ".extensionIDs=ijllemnldlcjjdehfbgepcheidlfendp"
	builds := [][]string{
		{"build", "-tags", "linkhandoff_test", "-ldflags", ldflags, "-o", testBinary, "."},
		{"build", "-ldflags", ldflags, "-o", releaseBinary, "."},
	}
	for _, args := range builds {
		cmd := exec.Command("go", args...)
		cmd.Env = append(os.Environ(), "CGO_ENABLED=0")
		if output, err := cmd.CombinedOutput(); err != nil {
			panic(string(output)) //nolint:forbidigo // test setup
		}
	}
	code := m.Run()
	_ = os.RemoveAll(dir)
	os.Exit(code)
}

func exeSuffix() string {
	if runtime.GOOS == "windows" {
		return ".exe"
	}
	return ""
}

type exchange struct {
	Name  string `json:"name"`
	Input struct {
		JSON *string `json:"json"`
		Hex  *string `json:"hex"`
	} `json:"input"`
	CloseInput bool     `json:"closeInput"`
	Response   string   `json:"response"`
	Opened     []string `json:"opened"`
}

func (e exchange) bytes(t *testing.T) []byte {
	t.Helper()
	if e.Input.JSON != nil {
		header := make([]byte, 4)
		binary.LittleEndian.PutUint32(header, uint32(len(*e.Input.JSON)))
		return append(header, *e.Input.JSON...)
	}
	data, err := hex.DecodeString(*e.Input.Hex)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

type hostRun struct {
	response []byte
	opened   []string
	log      string
	stderr   string
}

// startHost starts the host the way a browser does: origin argument, one
// request, stdin left open unless closeInput is set.
func startHost(t *testing.T, binaryPath string, input []byte, closeInput bool, args ...string) hostRun {
	t.Helper()
	dir := t.TempDir()
	openerLog := filepath.Join(dir, "opened.txt")
	cmd := exec.Command(binaryPath, append([]string{origin}, args...)...)
	cmd.Env = append(os.Environ(),
		"HOME="+dir, "USERPROFILE="+dir,
		"XDG_STATE_HOME="+filepath.Join(dir, "state"),
		"LOCALAPPDATA="+filepath.Join(dir, "local"),
		"LINK_HANDOFF_TEST_OPENER_LOG="+openerLog,
	)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = stdin.Close() })
	if _, err := stdin.Write(input); err != nil {
		t.Fatal(err)
	}
	if closeInput {
		_ = stdin.Close()
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("host failed: %v\n%s", err, stderr.String())
		}
	case <-time.After(exchangeWait):
		_ = cmd.Process.Kill()
		t.Fatal("the host did not answer while stdin stayed open")
	}

	data := stdout.Bytes()
	if len(data) < 4 || int(binary.LittleEndian.Uint32(data)) != len(data)-4 {
		t.Fatalf("not exactly one frame: %q", data)
	}
	run := hostRun{response: data[4:], stderr: stderr.String()}
	if recorded, err := os.ReadFile(openerLog); err == nil {
		run.opened = strings.Fields(string(recorded))
	}
	logDir := filepath.Join(dir, "state", "link-handoff")
	switch runtime.GOOS {
	case "darwin":
		logDir = filepath.Join(dir, "Library", "Logs", "link-handoff")
	case "windows":
		logDir = filepath.Join(dir, "local", "link-handoff", "logs")
	}
	if logText, err := os.ReadFile(filepath.Join(logDir, "host.log")); err == nil {
		run.log = string(logText)
	}
	return run
}

func currentPlatform(t *testing.T) string {
	t.Helper()
	p, ok := platform.FromGOOS(runtime.GOOS)
	if !ok {
		t.Skip("unsupported platform")
	}
	return string(p)
}

func TestGoldenExchanges(t *testing.T) {
	t.Parallel()
	data, err := os.ReadFile(exchangesFile)
	if err != nil {
		t.Fatal(err)
	}
	var file struct {
		Exchanges []exchange `json:"exchanges"`
	}
	if err := json.Unmarshal(data, &file); err != nil {
		t.Fatal(err)
	}
	if len(file.Exchanges) == 0 {
		t.Fatal("no exchanges")
	}
	replacer := strings.NewReplacer("{{version}}", testVersion, "{{platform}}", currentPlatform(t))
	for _, ex := range file.Exchanges {
		t.Run(ex.Name, func(t *testing.T) {
			t.Parallel()
			run := startHost(t, testBinary, ex.bytes(t), ex.CloseInput)
			if want := replacer.Replace(ex.Response); string(run.response) != want {
				t.Errorf("response = %s\nwant       %s", run.response, want)
			}
			if strings.Join(run.opened, "\n") != strings.Join(ex.Opened, "\n") {
				t.Errorf("opened = %q, want %q", run.opened, ex.Opened)
			}
			if run.stderr != "" {
				t.Errorf("stderr = %q", run.stderr)
			}
		})
	}
}

func framed(body string) []byte {
	header := make([]byte, 4)
	binary.LittleEndian.PutUint32(header, uint32(len(body)))
	return append(header, body...)
}

func TestIgnoresParentWindowArgument(t *testing.T) {
	t.Parallel()
	run := startHost(t, testBinary, framed(`{"v":1,"id":"a","type":"ping"}`), false, "--parent-window=0")
	if !bytes.Contains(run.response, []byte(`"type":"pong"`)) {
		t.Errorf("response = %s", run.response)
	}
}

func TestLogsWithoutURLsUnlessDebug(t *testing.T) {
	t.Parallel()
	const url = "https://example.com/private?token=1"
	run := startHost(t, testBinary, framed(`{"v":1,"id":"a","type":"open","url":"`+url+`"}`), false)
	if !strings.Contains(run.log, " INFO opened {}\n") || strings.Contains(run.log, "example.com") {
		t.Errorf("log = %q", run.log)
	}
	run = startHost(t, testBinary, framed(`{"v":1,"id":"a","type":"open","url":"`+url+`","debug":true}`), false)
	if !strings.Contains(run.log, ` INFO opened {"url":"`+url+`"}`) {
		t.Errorf("debug log = %q", run.log)
	}
}

func TestReleaseBuildHasNoTestOpener(t *testing.T) {
	t.Parallel()
	data, err := os.ReadFile(releaseBinary)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(data, []byte("LINK_HANDOFF_TEST_OPENER_LOG")) {
		t.Error("the release build contains the test opener")
	}
	testData, err := os.ReadFile(testBinary)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(testData, []byte("LINK_HANDOFF_TEST_OPENER_LOG")) {
		t.Error("the test build lacks the test opener; the check above proves nothing")
	}
	// A ping works without opening anything.
	run := startHost(t, releaseBinary, framed(`{"v":1,"id":"a","type":"ping"}`), false)
	if !bytes.Contains(run.response, []byte(`"version":"`+testVersion+`"`)) {
		t.Errorf("response = %s", run.response)
	}
}

func TestCommandLine(t *testing.T) {
	t.Parallel()
	tests := []struct {
		args   []string
		code   int
		stdout string
	}{
		{[]string{"--version"}, 0, testVersion + "\n"},
		{[]string{"--help"}, 0, "Usage: link-handoff-host <command> [options]\n"},
		{nil, 64, "Usage: link-handoff-host <command> [options]\n"},
		{[]string{"--bogus"}, 64, ""},
	}
	for _, tt := range tests {
		cmd := exec.Command(releaseBinary, tt.args...)
		cmd.Env = append(os.Environ(), "HOME="+t.TempDir())
		var stdout bytes.Buffer
		cmd.Stdout = &stdout
		err := cmd.Run()
		code := 0
		var exitError *exec.ExitError
		if errors.As(err, &exitError) {
			code = exitError.ExitCode()
		} else if err != nil {
			t.Fatal(err)
		}
		if code != tt.code || !strings.HasPrefix(stdout.String(), tt.stdout) {
			t.Errorf("%q: exit %d, stdout %q", tt.args, code, stdout.String())
		}
	}
}
