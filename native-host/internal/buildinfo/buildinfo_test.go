package buildinfo

import (
	"slices"
	"testing"
)

func TestSplitIDs(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name string
		in   string
		want []string
	}{
		{name: "empty", in: "", want: []string{}},
		{name: "one", in: "abc", want: []string{"abc"}},
		{name: "several with blanks", in: " abc, ,def,", want: []string{"abc", "def"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			if got := SplitIDs(tt.in); !slices.Equal(got, tt.want) {
				t.Errorf("SplitIDs(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

func TestDefaults(t *testing.T) {
	t.Parallel()
	if Version() == "" {
		t.Error("Version() is empty")
	}
	if got := ExtensionIDs(); len(got) != 0 {
		t.Errorf("ExtensionIDs() = %q, want none in an unstamped build", got)
	}
}
