package host

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/paweljelonek/link-handoff/native-host/internal/logging"
	"github.com/paweljelonek/link-handoff/native-host/internal/protocol"
)

type fakeOpener struct {
	opened []string
	err    error
	panics bool
}

func (o *fakeOpener) Open(url string) error {
	if o.panics {
		panic("opener exploded") //nolint:forbidigo // simulates a bug in a dependency
	}
	o.opened = append(o.opened, url)
	return o.err
}

type fakeLogger struct{ lines []string }

func (l *fakeLogger) record(level, event string, fields []logging.Field) {
	parts := []string{level, event}
	for _, field := range fields {
		parts = append(parts, fmt.Sprintf("%s=%v", field.Key, field.Value))
	}
	l.lines = append(l.lines, strings.Join(parts, " "))
}

func (l *fakeLogger) Info(event string, fields ...logging.Field)  { l.record("INFO", event, fields) }
func (l *fakeLogger) Error(event string, fields ...logging.Field) { l.record("ERROR", event, fields) }

var info = protocol.HostInfo{Version: "1.2.3", Platform: "linux", Protocol: protocol.Supported}

func frame(body string) []byte {
	header := make([]byte, 4)
	binary.LittleEndian.PutUint32(header, uint32(len(body)))
	return append(header, body...)
}

func exchange(t *testing.T, input []byte, opener *fakeOpener) (string, []string) {
	t.Helper()
	logger := &fakeLogger{}
	var output bytes.Buffer
	if _, err := Run(bytes.NewReader(input), &output, Dependencies{Opener: opener, Info: info, Logger: logger}); err != nil {
		t.Fatal(err)
	}
	data := output.Bytes()
	if len(data) < 4 || int(binary.LittleEndian.Uint32(data)) != len(data)-4 {
		t.Fatalf("bad frame %q", data)
	}
	return string(data[4:]), logger.lines
}

func TestExchanges(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name     string
		input    []byte
		opener   fakeOpener
		response string
		logs     []string
		opened   []string
	}{
		{
			name:     "ping",
			input:    frame(`{"v":1,"id":"a","type":"ping"}`),
			response: `{"v":1,"id":"a","ok":true,"type":"pong","host":{"version":"1.2.3","platform":"linux","protocol":{"min":1,"max":1}}}`,
			logs:     []string{"INFO ping"},
		},
		{
			name:     "open",
			input:    frame(`{"v":1,"id":"a","type":"open","url":"https://example.com/"}`),
			response: `{"v":1,"id":"a","ok":true,"type":"opened"}`,
			logs:     []string{"INFO opened"},
			opened:   []string{"https://example.com/"},
		},
		{
			name:     "open with debug logs the url",
			input:    frame(`{"v":1,"id":"a","type":"open","url":"https://example.com/","debug":true}`),
			response: `{"v":1,"id":"a","ok":true,"type":"opened"}`,
			logs:     []string{"INFO opened url=https://example.com/"},
			opened:   []string{"https://example.com/"},
		},
		{
			name:     "invalid url",
			input:    frame(`{"v":1,"id":"a","type":"open","url":"file:///etc/passwd"}`),
			response: `{"v":1,"id":"a","ok":false,"error":{"code":"UNSUPPORTED_SCHEME","message":"Only http and https URLs are allowed"}}`,
			logs:     []string{"INFO open rejected code=UNSUPPORTED_SCHEME"},
		},
		{
			name:     "invalid url with debug",
			input:    frame(`{"v":1,"id":"a","type":"open","url":"https://example.com/a b","debug":true}`),
			response: `{"v":1,"id":"a","ok":false,"error":{"code":"URL_FORBIDDEN_CHARS","message":"URL contains whitespace or control characters"}}`,
			logs:     []string{"INFO open rejected code=URL_FORBIDDEN_CHARS url=https://example.com/a b"},
		},
		{
			name:     "opener fails",
			input:    frame(`{"v":1,"id":"a","type":"open","url":"https://example.com/"}`),
			opener:   fakeOpener{err: errors.New("Could not start xdg-open: missing")},
			response: `{"v":1,"id":"a","ok":false,"error":{"code":"OPEN_FAILED","message":"Could not start xdg-open: missing"}}`,
			logs:     []string{"ERROR open failed reason=Could not start xdg-open: missing"},
			opened:   []string{"https://example.com/"},
		},
		{
			name:     "opener fails with debug",
			input:    frame(`{"v":1,"id":"a","type":"open","url":"https://example.com/","debug":true}`),
			opener:   fakeOpener{err: errors.New("boom")},
			response: `{"v":1,"id":"a","ok":false,"error":{"code":"OPEN_FAILED","message":"boom"}}`,
			logs:     []string{"ERROR open failed reason=boom url=https://example.com/"},
			opened:   []string{"https://example.com/"},
		},
		{
			name:     "bad request keeps the id",
			input:    frame(`{"v":2,"id":"a","type":"ping"}`),
			response: `{"v":1,"id":"a","ok":false,"error":{"code":"UNSUPPORTED_VERSION","message":"Protocol version 2 is not supported","protocol":{"min":1,"max":1}}}`,
			logs:     []string{"INFO request rejected code=UNSUPPORTED_VERSION"},
		},
		{
			name:     "unreadable request",
			input:    frame(`[]`),
			response: `{"v":1,"id":null,"ok":false,"error":{"code":"BAD_REQUEST","message":"Request must be an object"}}`,
			logs:     []string{"INFO request rejected code=BAD_REQUEST"},
		},
		{
			name:     "bad frame",
			input:    []byte{1},
			response: `{"v":1,"id":null,"ok":false,"error":{"code":"BAD_FRAME","message":"Input ended in the middle of a message"}}`,
			logs:     []string{"INFO request rejected code=BAD_FRAME"},
		},
		{
			name:     "panic becomes an internal error",
			input:    frame(`{"v":1,"id":"a","type":"open","url":"https://example.com/"}`),
			opener:   fakeOpener{panics: true},
			response: `{"v":1,"id":null,"ok":false,"error":{"code":"INTERNAL","message":"Unexpected host error"}}`,
			logs:     []string{"ERROR internal error reason=opener exploded"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			opener := tt.opener
			response, logs := exchange(t, tt.input, &opener)
			if response != tt.response {
				t.Errorf("response = %s\nwant       %s", response, tt.response)
			}
			if strings.Join(logs, "\n") != strings.Join(tt.logs, "\n") {
				t.Errorf("logs = %q, want %q", logs, tt.logs)
			}
			if strings.Join(opener.opened, " ") != strings.Join(tt.opened, " ") {
				t.Errorf("opened = %q, want %q", opener.opened, tt.opened)
			}
		})
	}
}

func TestOversizedResponseFallsBack(t *testing.T) {
	t.Parallel()
	huge := protocol.HostInfo{Version: strings.Repeat("x", protocol.MaxResponseBytes), Platform: "linux"}
	logger := &fakeLogger{}
	var output bytes.Buffer
	response, err := Run(bytes.NewReader(frame(`{"v":1,"id":"a","type":"ping"}`)), &output,
		Dependencies{Opener: &fakeOpener{}, Info: huge, Logger: logger})
	if err != nil {
		t.Fatal(err)
	}
	want := `{"v":1,"id":null,"ok":false,"error":{"code":"INTERNAL","message":"Response could not be encoded"}}`
	if got := output.String()[4:]; got != want {
		t.Errorf("response = %s", got)
	}
	if _, ok := response.(protocol.ErrorResponse); !ok {
		t.Errorf("returned %T", response)
	}
	if len(logger.lines) != 2 || logger.lines[1] != "ERROR response too large code=MESSAGE_TOO_LARGE" {
		t.Errorf("logs = %q", logger.lines)
	}
}

type failingWriter struct{}

func (failingWriter) Write([]byte) (int, error) { return 0, errors.New("pipe closed") }

func TestWriteFailure(t *testing.T) {
	t.Parallel()
	_, err := Run(bytes.NewReader(frame(`{"v":1,"id":"a","type":"ping"}`)), failingWriter{},
		Dependencies{Opener: &fakeOpener{}, Info: info, Logger: &fakeLogger{}})
	if err == nil || err.Error() != "write response: pipe closed" {
		t.Errorf("Run() error = %v", err)
	}
}
