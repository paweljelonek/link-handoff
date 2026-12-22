//go:build linkhandoff_test

package opener

import (
	"errors"
	"os"
)

// TestOpenerLogVariable names the file that receives URLs instead of opening them.
const TestOpenerLogVariable = "LINK_HANDOFF_TEST_OPENER_LOG"

const recordingFileMode = 0o600

// recording appends each URL to a file. It exists only in test builds.
type recording struct {
	file string
}

func (r recording) Open(url string) error {
	file, err := os.OpenFile(r.file, os.O_APPEND|os.O_CREATE|os.O_WRONLY, recordingFileMode)
	if err != nil {
		return err
	}
	_, writeErr := file.WriteString(url + "\n")
	return errors.Join(writeErr, file.Close())
}

// FromTestEnvironment returns the recording opener when the test variable is set.
func FromTestEnvironment(getenv func(string) string) (interface{ Open(string) error }, bool) {
	if file := getenv(TestOpenerLogVariable); file != "" {
		return recording{file: file}, true
	}
	return nil, false
}
