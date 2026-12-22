// Package logging appends one line per event to a local log file and keeps
// one rotated copy. Logging problems are reported on stderr and never fail
// a request. Lines never contain URLs unless the request asked for debug logging.
package logging

import (
	"bytes"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"time"

	"github.com/paweljelonek/link-handoff/native-host/internal/paths"
	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
)

const (
	kibibyte = 1024
	// MaxBytes is the size at which the log is rotated to host.log.1.
	MaxBytes = 1024 * kibibyte
	// FileName is the name of the log file.
	FileName = "host.log"

	// Logs are private to the user.
	dirMode  fs.FileMode = 0o700
	fileMode fs.FileMode = 0o600
	// timeLayout matches Date.prototype.toISOString.
	timeLayout = "2006-01-02T15:04:05.000Z"
)

// Field is one key and value attached to a log line, kept in order.
type Field struct {
	Key   string
	Value any
}

// FileSystem holds the file operations the logger needs.
type FileSystem interface {
	MkdirAll(dir string) error
	// Size returns the size of a file; ok is false when it does not exist.
	Size(path string) (size int64, ok bool, err error)
	Rename(from, to string) error
	Append(path, text string) error
}

// FileLogger writes log lines to a file in dir.
type FileLogger struct {
	fs            FileSystem
	dir           string
	file          string
	now           func() time.Time
	reportFailure func(message string)
}

// New creates a logger writing to dir/host.log.
func New(fileSystem FileSystem, p platform.Platform, dir string, now func() time.Time,
	reportFailure func(message string),
) *FileLogger {
	return &FileLogger{
		fs:            fileSystem,
		dir:           dir,
		file:          paths.Join(p, dir, FileName),
		now:           now,
		reportFailure: reportFailure,
	}
}

// Info logs an event.
func (l *FileLogger) Info(event string, fields ...Field) {
	l.write("INFO", event, fields)
}

// Error logs a failure.
func (l *FileLogger) Error(event string, fields ...Field) {
	l.write("ERROR", event, fields)
}

func (l *FileLogger) write(level, event string, fields []Field) {
	line := l.now().UTC().Format(timeLayout) + " " + level + " " + event + " " + encodeFields(fields) + "\n"
	if err := l.append(line); err != nil {
		l.reportFailure("Link Handoff: cannot write log " + l.file + ": " + err.Error() + "\n")
	}
}

func (l *FileLogger) append(line string) error {
	if err := l.fs.MkdirAll(l.dir); err != nil {
		return err
	}
	size, exists, err := l.fs.Size(l.file)
	if err != nil {
		return err
	}
	if exists && size >= MaxBytes {
		if err := l.fs.Rename(l.file, l.file+".1"); err != nil {
			return err
		}
	}
	return l.fs.Append(l.file, line)
}

// encodeFields writes fields as a JSON object in the given order, like
// JSON.stringify of the extension's field objects.
func encodeFields(fields []Field) string {
	var buffer bytes.Buffer
	buffer.WriteByte('{')
	for i, field := range fields {
		if i > 0 {
			buffer.WriteByte(',')
		}
		buffer.Write(encodeValue(field.Key))
		buffer.WriteByte(':')
		buffer.Write(encodeValue(field.Value))
	}
	buffer.WriteByte('}')
	return buffer.String()
}

func encodeValue(value any) []byte {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		return []byte("null")
	}
	return bytes.TrimSuffix(buffer.Bytes(), []byte("\n"))
}

// OSFileSystem is the real file system.
type OSFileSystem struct{}

// MkdirAll creates a directory and its parents.
func (OSFileSystem) MkdirAll(dir string) error {
	return os.MkdirAll(dir, dirMode)
}

// Size returns the size of a file.
func (OSFileSystem) Size(path string) (int64, bool, error) {
	info, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	return info.Size(), true, nil
}

// Rename moves a file, replacing the target.
func (OSFileSystem) Rename(from, to string) error {
	return os.Rename(from, to)
}

// Append appends text to a file, creating it when needed.
func (OSFileSystem) Append(path, text string) error {
	file, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, fileMode) //nolint:gosec // the log path comes from the install layout
	if err != nil {
		return err
	}
	_, writeErr := file.WriteString(text)
	return errors.Join(writeErr, file.Close())
}
