//go:build linkhandoff_test

package opener

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRecordingOpener(t *testing.T) {
	t.Parallel()
	file := filepath.Join(t.TempDir(), "opened.txt")
	recorder, ok := FromTestEnvironment(env(map[string]string{TestOpenerLogVariable: file}))
	if !ok {
		t.Fatal("no recording opener")
	}
	for _, url := range []string{"https://a.example/", "https://b.example/"} {
		if err := recorder.Open(url); err != nil {
			t.Fatal(err)
		}
	}
	if data, err := os.ReadFile(file); err != nil || string(data) != "https://a.example/\nhttps://b.example/\n" {
		t.Errorf("recorded %q, %v", data, err)
	}
	if _, ok := FromTestEnvironment(env(nil)); ok {
		t.Error("recording opener without the variable")
	}
	missing, _ := FromTestEnvironment(env(map[string]string{TestOpenerLogVariable: filepath.Join(file, "x")}))
	if err := missing.Open("https://a.example/"); err == nil {
		t.Error("recording into an impossible path succeeded")
	}
}
