// Package protocol defines native messaging protocol v1 spoken between the
// extension and the host: request parsing, responses and error codes.
package protocol

import (
	"bytes"
	"encoding/json"
	"fmt"
)

// Version is the protocol version spoken by this build.
const Version = 1

const (
	kibibyte = 1024
	mebibyte = kibibyte * kibibyte

	// MaxRequestBytes is the largest request the host accepts.
	MaxRequestBytes = 64 * kibibyte
	// MaxResponseBytes is the largest message a native host may send to the browser.
	MaxResponseBytes = mebibyte
)

// Range is a span of protocol versions.
type Range struct {
	Min int `json:"min"`
	Max int `json:"max"`
}

// Supported is the range of protocol versions this host speaks.
var Supported = Range{Min: Version, Max: Version}

// ErrorCode identifies an error reported by the host.
type ErrorCode string

// Error codes reported by the host, identical to the extension's HOST_ERROR_CODES.
const (
	BadFrame           ErrorCode = "BAD_FRAME"
	MessageTooLarge    ErrorCode = "MESSAGE_TOO_LARGE"
	BadJSON            ErrorCode = "BAD_JSON"
	BadRequest         ErrorCode = "BAD_REQUEST"
	UnsupportedVersion ErrorCode = "UNSUPPORTED_VERSION"
	UnknownType        ErrorCode = "UNKNOWN_TYPE"
	InvalidURL         ErrorCode = "INVALID_URL"
	UnsupportedScheme  ErrorCode = "UNSUPPORTED_SCHEME"
	URLTooLong         ErrorCode = "URL_TOO_LONG"
	URLForbiddenChars  ErrorCode = "URL_FORBIDDEN_CHARS"
	URLHasCredentials  ErrorCode = "URL_HAS_CREDENTIALS" //nolint:gosec // an error code, not a credential
	OpenFailed         ErrorCode = "OPEN_FAILED"
	Internal           ErrorCode = "INTERNAL"
)

// HostInfo describes the host in a pong.
type HostInfo struct {
	Version  string `json:"version"`
	Platform string `json:"platform"`
	Protocol Range  `json:"protocol"`
}

// Response types. Field order matches the objects built by the TypeScript
// sources, so the encoded JSON is byte for byte the same.
type (
	// PongResponse answers a ping.
	PongResponse struct {
		V    int      `json:"v"`
		ID   string   `json:"id"`
		OK   bool     `json:"ok"`
		Type string   `json:"type"`
		Host HostInfo `json:"host"`
	}

	// OpenedResponse confirms that the URL was handed to the operating system.
	OpenedResponse struct {
		V    int    `json:"v"`
		ID   string `json:"id"`
		OK   bool   `json:"ok"`
		Type string `json:"type"`
	}

	// HostError is the error carried by an ErrorResponse.
	HostError struct {
		Code    ErrorCode `json:"code"`
		Message string    `json:"message"`
		// Protocol is set with UnsupportedVersion: the versions the host speaks.
		Protocol *Range `json:"protocol,omitempty"`
	}

	// ErrorResponse reports a failed request; ID is nil when the request was unreadable.
	ErrorResponse struct {
		V     int       `json:"v"`
		ID    *string   `json:"id"`
		OK    bool      `json:"ok"`
		Error HostError `json:"error"`
	}
)

// Pong builds the answer to a ping.
func Pong(id string, host HostInfo) PongResponse {
	return PongResponse{V: Version, ID: id, OK: true, Type: "pong", Host: host}
}

// Opened builds the answer to a successful open.
func Opened(id string) OpenedResponse {
	return OpenedResponse{V: Version, ID: id, OK: true, Type: "opened"}
}

// Failure builds an error response; pass a nil id when the request was unreadable.
func Failure(id *string, hostError HostError) ErrorResponse {
	return ErrorResponse{V: Version, ID: id, OK: false, Error: hostError}
}

// Marshal encodes a message the way JSON.stringify does: compact, without
// HTML escaping and without a trailing newline.
func Marshal(message any) ([]byte, error) {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(message); err != nil {
		return nil, fmt.Errorf("encode message: %w", err)
	}
	return bytes.TrimSuffix(buffer.Bytes(), []byte("\n")), nil
}
