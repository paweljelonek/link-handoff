// Package host answers one native messaging exchange, as
// runtime.sendNativeMessage performs it: read the first request, write
// exactly one response.
package host

import (
	"errors"
	"fmt"
	"io"

	"github.com/paweljelonek/link-handoff/native-host/internal/codec"
	"github.com/paweljelonek/link-handoff/native-host/internal/logging"
	"github.com/paweljelonek/link-handoff/native-host/internal/protocol"
	"github.com/paweljelonek/link-handoff/native-host/internal/urlcheck"
)

// URLOpener opens a validated URL.
type URLOpener interface {
	Open(url string) error
}

// Logger records events; fields never contain URLs unless debug is requested.
type Logger interface {
	Info(event string, fields ...logging.Field)
	Error(event string, fields ...logging.Field)
}

// Dependencies are the host's side effects and identity.
type Dependencies struct {
	Opener URLOpener
	Info   protocol.HostInfo
	Logger Logger
}

// internalError is the fallback reply when the real one cannot be encoded.
var internalError = protocol.Failure(nil, protocol.HostError{
	Code:    protocol.Internal,
	Message: "Response could not be encoded",
})

// Handle answers one request document. The URL is validated again here: the
// host is the trust boundary, whatever the extension checked before.
func Handle(document []byte, deps Dependencies) any {
	request, rejected := protocol.ParseRequest(document)
	if rejected != nil {
		deps.Logger.Info("request rejected", logging.Field{Key: "code", Value: rejected.Code})
		return protocol.Failure(rejected.ID, rejected.HostError())
	}
	id := request.ID

	if request.Type == protocol.Ping {
		deps.Logger.Info("ping")
		return protocol.Pong(id, deps.Info)
	}

	url, invalid := urlcheck.Validate(request.URL)
	if invalid != nil {
		fields := []logging.Field{{Key: "code", Value: invalid.Code}}
		if request.Debug {
			fields = append(fields, logging.Field{Key: "url", Value: request.URL})
		}
		deps.Logger.Info("open rejected", fields...)
		return protocol.Failure(&id, protocol.HostError{Code: invalid.Code, Message: invalid.Message})
	}
	if err := deps.Opener.Open(url); err != nil {
		fields := []logging.Field{{Key: "reason", Value: err.Error()}}
		if request.Debug {
			fields = append(fields, logging.Field{Key: "url", Value: url})
		}
		deps.Logger.Error("open failed", fields...)
		return protocol.Failure(&id, protocol.HostError{Code: protocol.OpenFailed, Message: err.Error()})
	}
	var fields []logging.Field
	if request.Debug {
		fields = append(fields, logging.Field{Key: "url", Value: url})
	}
	deps.Logger.Info("opened", fields...)
	return protocol.Opened(id)
}

// Run reads the first request from input and writes one response frame to
// output. It returns the response, or an error when writing failed.
func Run(input io.Reader, output io.Writer, deps Dependencies) (any, error) {
	var response any
	document, frameError := codec.ReadFirstMessage(input, protocol.MaxRequestBytes)
	if frameError != nil {
		deps.Logger.Info("request rejected", logging.Field{Key: "code", Value: frameError.Code})
		response = protocol.Failure(nil, protocol.HostError{Code: frameError.Code, Message: frameError.Message})
	} else {
		response = handleSafely(document, deps)
	}

	frame, err := codec.EncodeFrame(response, protocol.MaxResponseBytes)
	if err != nil {
		code := protocol.Internal
		if tooLarge := (*codec.FrameError)(nil); errors.As(err, &tooLarge) {
			code = tooLarge.Code
		}
		deps.Logger.Error("response too large", logging.Field{Key: "code", Value: code})
		response = internalError
		if frame, err = codec.EncodeFrame(internalError, protocol.MaxResponseBytes); err != nil {
			return response, err
		}
	}
	if _, err := output.Write(frame); err != nil {
		return response, fmt.Errorf("write response: %w", err)
	}
	return response, nil
}

// handleSafely turns an unexpected failure in the handler into an INTERNAL
// error instead of leaving the browser without an answer.
func handleSafely(document []byte, deps Dependencies) (response any) {
	defer func() {
		if recovered := recover(); recovered != nil {
			deps.Logger.Error("internal error", logging.Field{Key: "reason", Value: fmt.Sprint(recovered)})
			response = protocol.Failure(nil, protocol.HostError{Code: protocol.Internal, Message: "Unexpected host error"})
		}
	}()
	return Handle(document, deps)
}
