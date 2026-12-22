package codec

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"testing"

	"github.com/paweljelonek/link-handoff/native-host/internal/protocol"
)

func frame(body string) []byte {
	header := make([]byte, HeaderBytes)
	binary.LittleEndian.PutUint32(header, uint32(len(body)))
	return append(header, body...)
}

// blockingReader returns its data and then blocks like an open pipe would;
// reading past the data fails the test instead.
type blockingReader struct {
	t    *testing.T
	data *bytes.Reader
}

func (r *blockingReader) Read(p []byte) (int, error) {
	if r.data.Len() == 0 {
		r.t.Fatal("read past the first frame: the host must not wait for end of input")
	}
	return r.data.Read(p)
}

type chunkReader struct{ chunks [][]byte }

func (r *chunkReader) Read(p []byte) (int, error) {
	if len(r.chunks) == 0 {
		return 0, io.EOF
	}
	n := copy(p, r.chunks[0])
	r.chunks[0] = r.chunks[0][n:]
	if len(r.chunks[0]) == 0 {
		r.chunks = r.chunks[1:]
	}
	return n, nil
}

type failingReader struct{}

func (failingReader) Read([]byte) (int, error) { return 0, errors.New("broken pipe") }

func TestReadFirstMessageStopsAfterTheFrame(t *testing.T) {
	t.Parallel()
	data := append(frame(`{"a":1}`), frame(`{"b":2}`)...)
	reader := &blockingReader{t: t, data: bytes.NewReader(frame(`{"a":1}`))}
	got, failure := ReadFirstMessage(reader, protocol.MaxRequestBytes)
	if failure != nil || string(got) != `{"a":1}` {
		t.Fatalf("got %s, %v", got, failure)
	}
	got, failure = ReadFirstMessage(bytes.NewReader(data), protocol.MaxRequestBytes)
	if failure != nil || string(got) != `{"a":1}` {
		t.Fatalf("got %s, %v", got, failure)
	}
}

func TestReadFirstMessageAcrossChunks(t *testing.T) {
	t.Parallel()
	whole := frame(`{"type":"ping"}`)
	reader := &chunkReader{chunks: [][]byte{whole[:1], whole[1:3], whole[3:9], whole[9:]}}
	got, failure := ReadFirstMessage(reader, protocol.MaxRequestBytes)
	if failure != nil || string(got) != `{"type":"ping"}` {
		t.Fatalf("got %s, %v", got, failure)
	}
}

func TestReadFirstMessageFailures(t *testing.T) {
	t.Parallel()
	oversized := make([]byte, HeaderBytes)
	binary.LittleEndian.PutUint32(oversized, protocol.MaxRequestBytes+1)
	tests := []struct {
		name    string
		input   io.Reader
		code    protocol.ErrorCode
		message string
	}{
		{"empty input", bytes.NewReader(nil), protocol.BadFrame, "Input ended before a message arrived"},
		{"partial header", bytes.NewReader([]byte{1, 0}), protocol.BadFrame, "Input ended in the middle of a message"},
		{"partial body", bytes.NewReader(frame(`{"a":1}`)[:7]), protocol.BadFrame, "Input ended in the middle of a message"},
		{"header only", bytes.NewReader(frame(`{}`)[:HeaderBytes]), protocol.BadFrame, "Input ended in the middle of a message"},
		{"read error", failingReader{}, protocol.BadFrame, "Input could not be read"},
		{"oversized without a body", bytes.NewReader(oversized), protocol.MessageTooLarge, "Frame of 65537 bytes exceeds 65536 bytes"},
		{"largest length", bytes.NewReader([]byte{0xff, 0xff, 0xff, 0xff}), protocol.MessageTooLarge, "Frame of 4294967295 bytes exceeds 65536 bytes"},
		{"empty body", bytes.NewReader(frame(``)), protocol.BadJSON, "Message is not valid JSON"},
		{"not json", bytes.NewReader(frame(`{nope`)), protocol.BadJSON, "Message is not valid JSON"},
		{"trailing data", bytes.NewReader(frame(`{} {}`)), protocol.BadJSON, "Message is not valid JSON"},
		{"byte order mark", bytes.NewReader(frame("\xef\xbb\xbf{}")), protocol.BadJSON, "Message is not valid JSON"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, failure := ReadFirstMessage(tt.input, protocol.MaxRequestBytes)
			if failure == nil {
				t.Fatalf("accepted %s", got)
			}
			if failure.Code != tt.code || failure.Message != tt.message {
				t.Errorf("got %v, want %s: %s", failure, tt.code, tt.message)
			}
		})
	}
}

func TestReadFirstMessageAcceptsTheLimit(t *testing.T) {
	t.Parallel()
	body := `"` + strings.Repeat("x", protocol.MaxRequestBytes-2) + `"`
	got, failure := ReadFirstMessage(bytes.NewReader(frame(body)), protocol.MaxRequestBytes)
	if failure != nil || len(got) != protocol.MaxRequestBytes {
		t.Fatalf("len %d, %v", len(got), failure)
	}
}

func TestEncodeFrame(t *testing.T) {
	t.Parallel()
	got, err := EncodeFrame(protocol.Opened("a"), protocol.MaxResponseBytes)
	if err != nil {
		t.Fatal(err)
	}
	want := frame(`{"v":1,"id":"a","ok":true,"type":"opened"}`)
	if !bytes.Equal(got, want) {
		t.Errorf("EncodeFrame() = %q, want %q", got, want)
	}
}

func TestEncodeFrameTooLarge(t *testing.T) {
	t.Parallel()
	_, err := EncodeFrame(strings.Repeat("x", 10), 11)
	var failure *FrameError
	if !errors.As(err, &failure) || failure.Code != protocol.MessageTooLarge ||
		failure.Error() != "MESSAGE_TOO_LARGE: Message of 12 bytes exceeds 11 bytes" {
		t.Errorf("EncodeFrame() error = %v", err)
	}
}

func TestEncodeFrameUnencodable(t *testing.T) {
	t.Parallel()
	if _, err := EncodeFrame(make(chan int), protocol.MaxResponseBytes); err == nil {
		t.Error("EncodeFrame(chan) succeeded")
	}
}

func FuzzReadFirstMessage(f *testing.F) {
	f.Add(frame(`{"v":1,"id":"a","type":"ping"}`))
	f.Add(frame(`{nope`))
	f.Add([]byte{0xff, 0xff, 0xff, 0xff})
	f.Add([]byte{1, 0})
	f.Fuzz(func(t *testing.T, input []byte) {
		const limit = 1024
		got, failure := ReadFirstMessage(bytes.NewReader(input), limit)
		if failure != nil {
			if failure.Code != protocol.BadFrame && failure.Code != protocol.BadJSON &&
				failure.Code != protocol.MessageTooLarge {
				t.Fatalf("unexpected code %s", failure.Code)
			}
			return
		}
		if len(got) > limit || !json.Valid(got) {
			t.Fatalf("accepted %q", got)
		}
		if !bytes.Equal(got, input[HeaderBytes:HeaderBytes+len(got)]) {
			t.Fatal("body differs from the input")
		}
	})
}
