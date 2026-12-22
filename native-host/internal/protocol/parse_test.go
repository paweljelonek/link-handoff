package protocol

import (
	"strings"
	"testing"
)

const testID = "123e4567-e89b-12d3-a456-426614174000"

func TestParseRequestAccepts(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name     string
		document string
		want     Request
	}{
		{
			name:     "ping",
			document: `{"v":1,"id":"` + testID + `","type":"ping"}`,
			want:     Request{V: 1, ID: testID, Type: Ping},
		},
		{
			name:     "open with debug and unknown fields",
			document: `{"v":1,"id":"` + testID + `","type":"open","url":"https://example.com/","debug":true,"x":1}`,
			want:     Request{V: 1, ID: testID, Type: Open, URL: "https://example.com/", Debug: true},
		},
		{
			name:     "debug false",
			document: `{"v":1,"id":"a","type":"ping","debug":false}`,
			want:     Request{V: 1, ID: "a", Type: Ping},
		},
		{
			name:     "version written as a float or exponent",
			document: `{"v":1.0,"id":"a","type":"ping"}`,
			want:     Request{V: 1, ID: "a", Type: Ping},
		},
		{
			name:     "exponent",
			document: `{"v":1e0,"id":"a","type":"ping"}`,
			want:     Request{V: 1, ID: "a", Type: Ping},
		},
		{
			name:     "last duplicate key wins",
			document: `{"v":1,"id":"a","type":"open","type":"ping"}`,
			want:     Request{V: 1, ID: "a", Type: Ping},
		},
		{
			name:     "escaped id",
			document: `{"v":1,"id":"\u0041","type":"ping"}`,
			want:     Request{V: 1, ID: "A", Type: Ping},
		},
		{
			name:     "longest id",
			document: `{"v":1,"id":"` + strings.Repeat("x", 64) + `","type":"ping"}`,
			want:     Request{V: 1, ID: strings.Repeat("x", 64), Type: Ping},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, rejected := ParseRequest([]byte(tt.document))
			if rejected != nil {
				t.Fatalf("ParseRequest rejected %s: %+v", tt.document, rejected)
			}
			if got != tt.want {
				t.Errorf("ParseRequest(%s) = %+v, want %+v", tt.document, got, tt.want)
			}
		})
	}
}

func TestParseRequestRejects(t *testing.T) {
	t.Parallel()
	id := `"id":"` + testID + `"`
	tests := []struct {
		document string
		hasID    bool
		code     ErrorCode
		message  string
	}{
		{`null`, false, BadRequest, "Request must be an object"},
		{`[]`, false, BadRequest, "Request must be an object"},
		{`"ping"`, false, BadRequest, "Request must be an object"},
		{`{"v":1} x`, false, BadRequest, "Request must be an object"},
		{`{"v":1,"type":"ping"}`, false, BadRequest, "Request id is missing or invalid"},
		{`{"v":1,"id":"","type":"ping"}`, false, BadRequest, "Request id is missing or invalid"},
		{`{"v":1,"id":"a b","type":"ping"}`, false, BadRequest, "Request id is missing or invalid"},
		{`{"v":1,"id":7,"type":"ping"}`, false, BadRequest, "Request id is missing or invalid"},
		{`{"v":1,"id":"` + strings.Repeat("x", 65) + `","type":"ping"}`, false, BadRequest, "Request id is missing or invalid"},
		{`{` + id + `,"type":"ping"}`, true, BadRequest, "Protocol version is missing or invalid"},
		{`{"v":"1",` + id + `,"type":"ping"}`, true, BadRequest, "Protocol version is missing or invalid"},
		{`{"v":1.5,` + id + `,"type":"ping"}`, true, BadRequest, "Protocol version is missing or invalid"},
		{`{"v":0,` + id + `,"type":"ping"}`, true, BadRequest, "Protocol version is missing or invalid"},
		{`{"v":-1,` + id + `,"type":"ping"}`, true, BadRequest, "Protocol version is missing or invalid"},
		{`{"v":1e400,` + id + `,"type":"ping"}`, true, BadRequest, "Protocol version is missing or invalid"},
		{`{"v":9007199254740992,` + id + `,"type":"ping"}`, true, BadRequest, "Protocol version is missing or invalid"},
		{`{"v":null,` + id + `,"type":"ping"}`, true, BadRequest, "Protocol version is missing or invalid"},
		{`{"v":1,` + id + `,"type":"ping","debug":"yes"}`, true, BadRequest, "debug must be true or false"},
		{`{"v":1,` + id + `,"type":"ping","debug":null}`, true, BadRequest, "debug must be true or false"},
		{`{"v":1,` + id + `}`, true, BadRequest, "Request type is missing"},
		{`{"v":1,` + id + `,"type":1}`, true, BadRequest, "Request type is missing"},
		{`{"v":1,` + id + `,"type":"open"}`, true, BadRequest, "url must be text"},
		{`{"v":1,` + id + `,"type":"open","url":42}`, true, BadRequest, "url must be text"},
		{`{"v":1,` + id + `,"type":"shell","command":"rm"}`, true, UnknownType, "Unknown request type"},
		{`{"v":2,` + id + `,"type":"ping"}`, true, UnsupportedVersion, "Protocol version 2 is not supported"},
		{`{"v":9007199254740991,` + id + `,"type":"ping"}`, true, UnsupportedVersion, "Protocol version 9007199254740991 is not supported"},
	}
	for _, tt := range tests {
		t.Run(tt.document, func(t *testing.T) {
			t.Parallel()
			_, rejected := ParseRequest([]byte(tt.document))
			if rejected == nil {
				t.Fatalf("ParseRequest accepted %s", tt.document)
			}
			if rejected.Code != tt.code || rejected.Message != tt.message {
				t.Errorf("got %s %q, want %s %q", rejected.Code, rejected.Message, tt.code, tt.message)
			}
			if (rejected.ID != nil) != tt.hasID || (tt.hasID && *rejected.ID != testID) {
				t.Errorf("id = %v, want present=%v", rejected.ID, tt.hasID)
			}
			wantRange := tt.code == UnsupportedVersion
			if (rejected.Protocol != nil) != wantRange {
				t.Errorf("protocol = %v, want present=%v", rejected.Protocol, wantRange)
			}
			if got := rejected.HostError(); got.Code != tt.code || got.Message != tt.message {
				t.Errorf("HostError() = %+v", got)
			}
		})
	}
}

func FuzzParseRequest(f *testing.F) {
	for _, seed := range []string{
		`{"v":1,"id":"a","type":"ping"}`,
		`{"v":1,"id":"a","type":"open","url":"https://example.com/","debug":true}`,
		`{"v":2,"id":"a","type":"ping"}`,
		`[]`, `null`, `{"v":1e400}`,
	} {
		f.Add([]byte(seed))
	}
	f.Fuzz(func(t *testing.T, document []byte) {
		request, rejected := ParseRequest(document)
		if rejected != nil {
			if rejected.Code == "" || rejected.Message == "" {
				t.Fatalf("empty rejection %+v", rejected)
			}
			return
		}
		if request.V != Version || !requestIDPattern.MatchString(request.ID) {
			t.Fatalf("accepted invalid request %+v", request)
		}
		if request.Type != Ping && request.Type != Open {
			t.Fatalf("accepted unknown type %q", request.Type)
		}
	})
}
