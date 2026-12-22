// Package urlcheck validates URLs before they are handed to the operating
// system. It is the host's trust boundary.
//
// The extension sends the WHATWG serialization (URL.href) of every link.
// Go's net/url is not a WHATWG parser, so instead of normalizing again the
// host accepts only URLs that are already in that form, as far as it matters
// for safety, and passes them on unchanged.
package urlcheck

import (
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/paweljelonek/link-handoff/native-host/internal/protocol"
)

// MaxLength is the longest URL accepted, in bytes. Every accepted URL is
// ASCII, so this equals the extension's limit in characters. It is far below
// the Windows command line limit of 32 767 characters.
const MaxLength = 8192

const (
	maxPort        = 65535
	schemeSuffix   = "://"
	authorityEnd   = "/?#"
	messageTooLong = "URL is longer than 8192 characters"
)

// Error explains why a URL is rejected.
type Error struct {
	Code    protocol.ErrorCode
	Message string
}

func (e *Error) Error() string {
	return string(e.Code) + ": " + e.Message
}

var schemePattern = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9+.-]*$`)

// Validate returns the URL unchanged when it may be opened. Checks run in
// the order of validateOpenableUrl in the extension, so both report the same
// code for the same problem: length, whitespace and control characters,
// scheme, characters, form, credentials.
func Validate(input string) (string, *Error) {
	if input == "" {
		return "", fail(protocol.InvalidURL, "URL must be a non-empty string")
	}
	if len(input) > MaxLength {
		return "", fail(protocol.URLTooLong, messageTooLong)
	}
	if hasWhitespaceOrControl(input) {
		return "", fail(protocol.URLForbiddenChars, "URL contains whitespace or control characters")
	}

	colon := strings.IndexByte(input, ':')
	if colon < 0 || !schemePattern.MatchString(input[:colon]) {
		return "", fail(protocol.InvalidURL, "URL cannot be parsed")
	}
	scheme := input[:colon]
	if !strings.EqualFold(scheme, "http") && !strings.EqualFold(scheme, "https") {
		return "", fail(protocol.UnsupportedScheme, "Only http and https URLs are allowed")
	}
	if !hasOnlyAllowedCharacters(input) {
		return "", fail(protocol.URLForbiddenChars, "URL contains characters that are not allowed")
	}
	if scheme != "http" && scheme != "https" || !strings.HasPrefix(input[colon:], schemeSuffix) {
		return "", notCanonical()
	}

	rest := input[colon+len(schemeSuffix):]
	end := strings.IndexAny(rest, authorityEnd)
	if end < 0 || rest[end] != '/' {
		// The serialization of an http(s) URL always has a path after the host.
		return "", notCanonical()
	}
	authority := rest[:end]
	if strings.Contains(authority, "@") {
		return "", fail(protocol.URLHasCredentials, "URLs with embedded credentials are not allowed")
	}
	if !isCanonicalAuthority(scheme, authority) {
		return "", notCanonical()
	}
	return input, nil
}

// isCanonicalAuthority checks host and port with net/url. Only the authority
// is parsed: path, query and fragment are passed on as the extension
// serialized them, including percent signs net/url would refuse.
func isCanonicalAuthority(scheme, authority string) bool {
	if authority == "" || authority != strings.ToLower(authority) {
		return false
	}
	parsed, err := url.Parse(scheme + schemeSuffix + authority + "/")
	if err != nil || parsed.Host != authority || parsed.Hostname() == "" {
		return false
	}
	if port := parsed.Port(); port != "" {
		number, err := strconv.Atoi(port)
		if err != nil || number > maxPort {
			return false
		}
	}
	return true
}

// hasWhitespaceOrControl matches RAW_FORBIDDEN in the extension: C0 and C1
// controls, space, DEL and the Unicode line and paragraph separators.
func hasWhitespaceOrControl(input string) bool {
	const (
		lastC0        = 0x20
		firstC1       = 0x7f
		lastC1        = 0x9f
		lineSeparator = 0x2028
		paragraphSep  = 0x2029
	)
	for _, r := range input {
		if r <= lastC0 || r >= firstC1 && r <= lastC1 || r == lineSeparator || r == paragraphSep {
			return true
		}
	}
	return false
}

// hasOnlyAllowedCharacters matches SERIALIZED_ALLOWED in the extension:
// printable ASCII without quotes, angle brackets, backslashes or backticks,
// characters that could change how a command line is split or interpreted.
func hasOnlyAllowedCharacters(input string) bool {
	for i := range len(input) {
		if !allowed(input[i]) {
			return false
		}
	}
	return true
}

func allowed(b byte) bool {
	switch {
	case b <= ' ' || b >= 0x7f:
		return false
	case b == '"' || b == '<' || b == '>' || b == '\\' || b == '`':
		return false
	default:
		return true
	}
}

func notCanonical() *Error {
	return fail(protocol.InvalidURL, "URL is not in canonical form")
}

func fail(code protocol.ErrorCode, message string) *Error {
	return &Error{Code: code, Message: message}
}
