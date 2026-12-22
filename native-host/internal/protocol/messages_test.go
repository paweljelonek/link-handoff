package protocol

import "testing"

func TestLimits(t *testing.T) {
	t.Parallel()
	if MaxRequestBytes != 65536 || MaxResponseBytes != 1048576 || Version != 1 {
		t.Errorf("limits = %d, %d, v%d", MaxRequestBytes, MaxResponseBytes, Version)
	}
}

func TestMarshalMatchesJSONStringify(t *testing.T) {
	t.Parallel()
	id := "abc"
	supported := Supported
	host := HostInfo{Version: "0.1.0", Platform: "linux", Protocol: Supported}
	tests := []struct {
		name    string
		message any
		want    string
	}{
		{"pong", Pong(id, host), `{"v":1,"id":"abc","ok":true,"type":"pong","host":{"version":"0.1.0","platform":"linux","protocol":{"min":1,"max":1}}}`},
		{"opened", Opened(id), `{"v":1,"id":"abc","ok":true,"type":"opened"}`},
		{"error without id", Failure(nil, HostError{Code: BadJSON, Message: "Message is not valid JSON"}), `{"v":1,"id":null,"ok":false,"error":{"code":"BAD_JSON","message":"Message is not valid JSON"}}`},
		{"error with range", Failure(&id, HostError{Code: UnsupportedVersion, Message: "x", Protocol: &supported}), `{"v":1,"id":"abc","ok":false,"error":{"code":"UNSUPPORTED_VERSION","message":"x","protocol":{"min":1,"max":1}}}`},
		{"no html escaping", Failure(&id, HostError{Code: OpenFailed, Message: "a <b> & c"}), `{"v":1,"id":"abc","ok":false,"error":{"code":"OPEN_FAILED","message":"a <b> & c"}}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, err := Marshal(tt.message)
			if err != nil {
				t.Fatal(err)
			}
			if string(got) != tt.want {
				t.Errorf("Marshal() = %s\nwant %s", got, tt.want)
			}
		})
	}
}

func TestMarshalFails(t *testing.T) {
	t.Parallel()
	if _, err := Marshal(func() {}); err == nil {
		t.Error("Marshal(func) succeeded")
	}
}
