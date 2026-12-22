// Package codec reads and writes native messaging frames: a 32-bit unsigned
// length in native byte order followed by that many bytes of UTF-8 JSON.
// Every supported target (x64, arm64) is little-endian.
package codec

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"strconv"

	"github.com/paweljelonek/link-handoff/native-host/internal/protocol"
)

// HeaderBytes is the size of the length prefix.
const HeaderBytes = 4

// FrameError is a frame that cannot be read or written.
type FrameError struct {
	Code    protocol.ErrorCode
	Message string
}

func (e *FrameError) Error() string {
	return string(e.Code) + ": " + e.Message
}

// ReadFirstMessage reads one frame and returns its JSON document. It stops
// right after the frame: the browser keeps stdin open while it waits for the
// reply, so end of input is never awaited. The declared length is checked
// before anything is allocated for the body.
func ReadFirstMessage(input io.Reader, maxBytes uint32) ([]byte, *FrameError) {
	var header [HeaderBytes]byte
	if read, err := io.ReadFull(input, header[:]); err != nil {
		return nil, endOfInput(read == 0, err)
	}
	length := binary.LittleEndian.Uint32(header[:])
	if length > maxBytes {
		return nil, &FrameError{
			Code: protocol.MessageTooLarge,
			Message: "Frame of " + strconv.FormatUint(uint64(length), 10) +
				" bytes exceeds " + strconv.FormatUint(uint64(maxBytes), 10) + " bytes",
		}
	}
	body := make([]byte, length)
	if _, err := io.ReadFull(input, body); err != nil {
		return nil, endOfInput(false, err)
	}
	if !json.Valid(body) {
		return nil, &FrameError{Code: protocol.BadJSON, Message: "Message is not valid JSON"}
	}
	return body, nil
}

func endOfInput(nothingRead bool, err error) *FrameError {
	switch {
	case !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF):
		return &FrameError{Code: protocol.BadFrame, Message: "Input could not be read"}
	case nothingRead:
		return &FrameError{Code: protocol.BadFrame, Message: "Input ended before a message arrived"}
	default:
		return &FrameError{Code: protocol.BadFrame, Message: "Input ended in the middle of a message"}
	}
}

// EncodeFrame encodes one message; it fails when the JSON is larger than maxBytes.
func EncodeFrame(message any, maxBytes int) ([]byte, error) {
	body, err := protocol.Marshal(message)
	if err != nil {
		return nil, err
	}
	if len(body) > maxBytes {
		return nil, &FrameError{
			Code: protocol.MessageTooLarge,
			Message: "Message of " + strconv.Itoa(len(body)) + " bytes exceeds " +
				strconv.Itoa(maxBytes) + " bytes",
		}
	}
	frame := make([]byte, HeaderBytes, HeaderBytes+len(body))
	binary.LittleEndian.PutUint32(frame, uint32(len(body))) //nolint:gosec // bounded by maxBytes, at most 1 MiB
	return append(frame, body...), nil
}
