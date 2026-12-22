package urlcheck

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/paweljelonek/link-handoff/native-host/internal/protocol"
)

// vectorsFile is shared with the extension's tests in packages/core.
var vectorsFile = filepath.Join("..", "..", "..", "testdata", "handoff-urls.json")

type vectorInput struct {
	text string
}

func (in *vectorInput) UnmarshalJSON(data []byte) error {
	if err := json.Unmarshal(data, &in.text); err == nil {
		return nil
	}
	var padded struct {
		Prefix string `json:"prefix"`
		Pad    string `json:"pad"`
		Length int    `json:"length"`
	}
	if err := json.Unmarshal(data, &padded); err != nil {
		return err
	}
	if len(padded.Pad) != 1 || padded.Length < len(padded.Prefix) {
		return errors.New("invalid padded input")
	}
	in.text = padded.Prefix + strings.Repeat(padded.Pad, padded.Length-len(padded.Prefix))
	return nil
}

type result struct {
	OK    bool               `json:"ok"`
	Value string             `json:"value"`
	Code  protocol.ErrorCode `json:"code"`
}

type vector struct {
	Name      string      `json:"name"`
	Input     vectorInput `json:"input"`
	Extension result      `json:"extension"`
	Host      result      `json:"host"`
}

func loadVectors(tb testing.TB) []vector {
	tb.Helper()
	data, err := os.ReadFile(vectorsFile)
	if err != nil {
		tb.Fatal(err)
	}
	var file struct {
		Vectors []vector `json:"vectors"`
	}
	if err := json.Unmarshal(data, &file); err != nil {
		tb.Fatal(err)
	}
	if len(file.Vectors) == 0 {
		tb.Fatal("no vectors")
	}
	return file.Vectors
}

func TestSharedVectors(t *testing.T) {
	t.Parallel()
	for _, v := range loadVectors(t) {
		t.Run(v.Name, func(t *testing.T) {
			t.Parallel()
			got, rejected := Validate(v.Input.text)
			switch {
			case v.Host.OK && rejected != nil:
				t.Errorf("Validate(%q) rejected: %v", v.Input.text, rejected)
			case v.Host.OK && got != v.Input.text:
				t.Errorf("Validate(%q) = %q, want the input unchanged", v.Input.text, got)
			case !v.Host.OK && rejected == nil:
				t.Errorf("Validate(%q) accepted, want %s", v.Input.text, v.Host.Code)
			case !v.Host.OK && rejected.Code != v.Host.Code:
				t.Errorf("Validate(%q) = %v, want %s", v.Input.text, rejected, v.Host.Code)
			}
		})
	}
}

// Every URL the extension sends must reach the browser unchanged.
func TestAcceptsEverythingTheExtensionSends(t *testing.T) {
	t.Parallel()
	for _, v := range loadVectors(t) {
		if !v.Extension.OK {
			continue
		}
		got, rejected := Validate(v.Extension.Value)
		if rejected != nil || got != v.Extension.Value {
			t.Errorf("%s: Validate(%q) = %q, %v", v.Name, v.Extension.Value, got, rejected)
		}
	}
}

// Where both sides reject, they agree on the reason.
func TestSameRejectionCodesAsTheExtension(t *testing.T) {
	t.Parallel()
	for _, v := range loadVectors(t) {
		if !v.Extension.OK && !v.Host.OK && v.Extension.Code != v.Host.Code {
			t.Errorf("%s: extension %s, host %s", v.Name, v.Extension.Code, v.Host.Code)
		}
	}
}

func TestMessages(t *testing.T) {
	t.Parallel()
	tests := []struct {
		input   string
		message string
	}{
		{"", "URL must be a non-empty string"},
		{strings.Repeat("a", MaxLength+1), "URL is longer than 8192 characters"},
		{"https://a.example/ x", "URL contains whitespace or control characters"},
		{"example", "URL cannot be parsed"},
		{"ftp://a.example/", "Only http and https URLs are allowed"},
		{"https://a.example/<", "URL contains characters that are not allowed"},
		{"https://a.example", "URL is not in canonical form"},
		{"https://u@a.example/", "URLs with embedded credentials are not allowed"},
	}
	for _, tt := range tests {
		_, rejected := Validate(tt.input)
		if rejected == nil || rejected.Message != tt.message {
			t.Errorf("Validate(%.40q) = %v, want %q", tt.input, rejected, tt.message)
			continue
		}
		if !strings.HasSuffix(rejected.Error(), tt.message) {
			t.Errorf("Error() = %q", rejected.Error())
		}
	}
}

func FuzzValidate(f *testing.F) {
	for _, v := range loadVectors(f) {
		f.Add(v.Input.text)
		if v.Extension.OK {
			f.Add(v.Extension.Value)
		}
	}
	f.Fuzz(func(t *testing.T, input string) {
		got, rejected := Validate(input)
		if rejected != nil {
			if got != "" || rejected.Code == "" {
				t.Fatalf("inconsistent rejection %q, %v", got, rejected)
			}
			return
		}
		if got != input || len(got) > MaxLength {
			t.Fatalf("Validate(%q) = %q", input, got)
		}
		if !strings.HasPrefix(got, "http://") && !strings.HasPrefix(got, "https://") {
			t.Fatalf("accepted scheme in %q", got)
		}
		if !hasOnlyAllowedCharacters(got) {
			t.Fatalf("accepted forbidden characters in %q", got)
		}
		authority := strings.TrimPrefix(strings.TrimPrefix(got, "http://"), "https://")
		if host, _, _ := strings.Cut(authority, "/"); host == "" || strings.Contains(host, "@") {
			t.Fatalf("accepted authority %q", host)
		}
	})
}
