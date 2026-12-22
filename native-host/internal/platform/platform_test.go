package platform

import "testing"

func TestFromGOOS(t *testing.T) {
	t.Parallel()
	tests := []struct {
		goos string
		want Platform
		ok   bool
	}{
		{"linux", Linux, true},
		{"darwin", Darwin, true},
		{"windows", Windows, true},
		{"freebsd", "", false},
		{"", "", false},
	}
	for _, tt := range tests {
		got, ok := FromGOOS(tt.goos)
		if got != tt.want || ok != tt.ok {
			t.Errorf("FromGOOS(%q) = %q, %v; want %q, %v", tt.goos, got, ok, tt.want, tt.ok)
		}
	}
}
