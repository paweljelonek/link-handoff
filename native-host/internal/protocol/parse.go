package protocol

import (
	"bytes"
	"encoding/json"
	"math"
	"regexp"
	"strconv"
)

// RequestType names a request.
type RequestType string

// Request types.
const (
	Ping RequestType = "ping"
	Open RequestType = "open"
)

// Request is a validated request. URL is set for Open and is not yet validated.
type Request struct {
	V     int
	ID    string
	Debug bool
	Type  RequestType
	URL   string
}

// RequestError explains why a request was rejected. ID is nil when the
// request id could not be read.
type RequestError struct {
	ID      *string
	Code    ErrorCode
	Message string
	// Protocol is set with UnsupportedVersion.
	Protocol *Range
}

// HostError converts the rejection into the error sent back to the extension.
func (e *RequestError) HostError() HostError {
	return HostError{Code: e.Code, Message: e.Message, Protocol: e.Protocol}
}

// requestIDPattern allows up to 64 letters, digits or hyphens; crypto.randomUUID() fits.
var requestIDPattern = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}$`)

// maxSafeInteger is Number.MAX_SAFE_INTEGER.
const maxSafeInteger = 1<<53 - 1

// ParseRequest reads a request sent by the extension from a JSON document.
// It mirrors parseRequest in the TypeScript core, including JSON.parse
// semantics: the last duplicate key wins and 1.0 is the integer 1.
func ParseRequest(document []byte) (Request, *RequestError) {
	value, ok := decodeObject(document)
	if !ok {
		return Request{}, &RequestError{Code: BadRequest, Message: "Request must be an object"}
	}
	id, ok := value["id"].(string)
	if !ok || !requestIDPattern.MatchString(id) {
		return Request{}, &RequestError{Code: BadRequest, Message: "Request id is missing or invalid"}
	}
	fail := func(code ErrorCode, message string) (Request, *RequestError) {
		return Request{}, &RequestError{ID: &id, Code: code, Message: message}
	}

	version, ok := safePositiveInteger(value["v"])
	if !ok {
		return fail(BadRequest, "Protocol version is missing or invalid")
	}
	if version < int64(Supported.Min) || version > int64(Supported.Max) {
		supported := Supported
		return Request{}, &RequestError{
			ID:       &id,
			Code:     UnsupportedVersion,
			Message:  "Protocol version " + strconv.FormatInt(version, 10) + " is not supported",
			Protocol: &supported,
		}
	}
	request := Request{V: int(version), ID: id}

	if debug, present := value["debug"]; present {
		flag, isBool := debug.(bool)
		if !isBool {
			return fail(BadRequest, "debug must be true or false")
		}
		request.Debug = flag
	}

	requestType, ok := value["type"].(string)
	if !ok {
		return fail(BadRequest, "Request type is missing")
	}
	switch RequestType(requestType) {
	case Ping:
		request.Type = Ping
		return request, nil
	case Open:
		url, isString := value["url"].(string)
		if !isString {
			return fail(BadRequest, "url must be text")
		}
		request.Type = Open
		request.URL = url
		return request, nil
	default:
		return fail(UnknownType, "Unknown request type")
	}
}

// decodeObject decodes a JSON object, keeping numbers as text.
func decodeObject(document []byte) (map[string]any, bool) {
	if !json.Valid(document) {
		return nil, false
	}
	decoder := json.NewDecoder(bytes.NewReader(document))
	decoder.UseNumber()
	var value any
	if err := decoder.Decode(&value); err != nil {
		return nil, false
	}
	object, ok := value.(map[string]any)
	return object, ok
}

// safePositiveInteger accepts what Number.isSafeInteger(v) && v > 0 accepts.
func safePositiveInteger(value any) (int64, bool) {
	number, ok := value.(json.Number)
	if !ok {
		return 0, false
	}
	parsed, err := strconv.ParseFloat(number.String(), 64)
	if err != nil || parsed != math.Trunc(parsed) || parsed <= 0 || parsed > maxSafeInteger {
		return 0, false
	}
	return int64(parsed), true
}
