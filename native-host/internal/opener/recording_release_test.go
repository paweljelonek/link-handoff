//go:build !linkhandoff_test

package opener

import "testing"

func TestReleaseBuildHasNoRecordingOpener(t *testing.T) {
	t.Parallel()
	always := func(string) string { return "/tmp/opened.txt" }
	if recorder, ok := FromTestEnvironment(always); ok || recorder != nil {
		t.Error("a release build returned a recording opener")
	}
}
