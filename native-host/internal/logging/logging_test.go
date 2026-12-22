package logging

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
)

type fakeFS struct {
	files    map[string]string
	renamed  []string
	failWith error
	failOn   string
}

func (f *fakeFS) fail(operation string) error {
	if f.failOn == operation {
		return f.failWith
	}
	return nil
}

func (f *fakeFS) MkdirAll(string) error { return f.fail("mkdir") }

func (f *fakeFS) Size(path string) (int64, bool, error) {
	if err := f.fail("size"); err != nil {
		return 0, false, err
	}
	text, ok := f.files[path]
	return int64(len(text)), ok, nil
}

func (f *fakeFS) Rename(from, to string) error {
	if err := f.fail("rename"); err != nil {
		return err
	}
	f.files[to] = f.files[from]
	delete(f.files, from)
	f.renamed = append(f.renamed, from+" -> "+to)
	return nil
}

func (f *fakeFS) Append(path, text string) error {
	if err := f.fail("append"); err != nil {
		return err
	}
	f.files[path] += text
	return nil
}

var fixedTime = time.Date(2026, 12, 22, 9, 30, 1, 234_000_000, time.FixedZone("CET", 3600))

func newLogger(fs FileSystem, reports *[]string) *FileLogger {
	return New(fs, platform.Linux, "/logs", func() time.Time { return fixedTime },
		func(message string) { *reports = append(*reports, message) })
}

func TestLineFormat(t *testing.T) {
	t.Parallel()
	fs := &fakeFS{files: map[string]string{}}
	var reports []string
	logger := newLogger(fs, &reports)
	logger.Info("ping")
	logger.Error("open failed", Field{Key: "reason", Value: `a "b" <c>`}, Field{Key: "count", Value: 2},
		Field{Key: "ok", Value: true}, Field{Key: "none", Value: nil})
	logger.Info("bad value", Field{Key: "x", Value: func() {}})
	want := "2026-12-22T08:30:01.234Z INFO ping {}\n" +
		`2026-12-22T08:30:01.234Z ERROR open failed {"reason":"a \"b\" <c>","count":2,"ok":true,"none":null}` + "\n" +
		`2026-12-22T08:30:01.234Z INFO bad value {"x":null}` + "\n"
	if got := fs.files["/logs/host.log"]; got != want {
		t.Errorf("log =\n%s\nwant\n%s", got, want)
	}
	if len(reports) != 0 {
		t.Errorf("reports = %q", reports)
	}
}

func TestRotation(t *testing.T) {
	t.Parallel()
	fs := &fakeFS{files: map[string]string{"/logs/host.log": strings.Repeat("x", MaxBytes)}}
	var reports []string
	newLogger(fs, &reports).Info("ping")
	if len(fs.renamed) != 1 || fs.renamed[0] != "/logs/host.log -> /logs/host.log.1" {
		t.Errorf("renamed = %q", fs.renamed)
	}
	if got := fs.files["/logs/host.log"]; !strings.HasSuffix(got, "INFO ping {}\n") || len(got) > 100 {
		t.Errorf("new log = %q", got)
	}
}

func TestNoRotationBelowLimit(t *testing.T) {
	t.Parallel()
	fs := &fakeFS{files: map[string]string{"/logs/host.log": strings.Repeat("x", MaxBytes-1)}}
	var reports []string
	newLogger(fs, &reports).Info("ping")
	if len(fs.renamed) != 0 {
		t.Errorf("renamed = %q", fs.renamed)
	}
}

func TestFailuresGoToStderr(t *testing.T) {
	t.Parallel()
	for _, operation := range []string{"mkdir", "size", "rename", "append"} {
		fs := &fakeFS{
			files:    map[string]string{"/logs/host.log": strings.Repeat("x", MaxBytes)},
			failOn:   operation,
			failWith: errors.New("disk full"),
		}
		var reports []string
		newLogger(fs, &reports).Info("ping")
		if len(reports) != 1 || reports[0] != "Link Handoff: cannot write log /logs/host.log: disk full\n" {
			t.Errorf("%s: reports = %q", operation, reports)
		}
	}
}

func TestOSFileSystem(t *testing.T) {
	t.Parallel()
	dir := filepath.Join(t.TempDir(), "a", "b")
	file := filepath.Join(dir, FileName)
	fs := OSFileSystem{}
	if err := fs.MkdirAll(dir); err != nil {
		t.Fatal(err)
	}
	if _, exists, err := fs.Size(file); exists || err != nil {
		t.Fatalf("Size(missing) = %v, %v", exists, err)
	}
	for range 2 {
		if err := fs.Append(file, "line\n"); err != nil {
			t.Fatal(err)
		}
	}
	if size, exists, err := fs.Size(file); size != 10 || !exists || err != nil {
		t.Fatalf("Size() = %d, %v, %v", size, exists, err)
	}
	if err := fs.Rename(file, file+".1"); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(file + ".1"); err != nil || string(data) != "line\nline\n" {
		t.Fatalf("rotated = %q, %v", data, err)
	}
	if err := fs.Append(filepath.Join(dir, "missing", "x.log"), "x"); err == nil {
		t.Error("Append into a missing directory succeeded")
	}
	// A path below a file is an error on Unix (ENOTDIR) but simply missing on Windows.
	_, exists, err := fs.Size(filepath.Join(file+".1", "child"))
	if runtime.GOOS == "windows" {
		if exists || err != nil {
			t.Errorf("Size below a file = %v, %v; want missing", exists, err)
		}
	} else if err == nil {
		t.Error("Size below a file succeeded")
	}
}

func TestRealLogger(t *testing.T) {
	t.Parallel()
	dir := filepath.Join(t.TempDir(), "logs")
	logger := New(OSFileSystem{}, platform.Linux, dir, time.Now, func(message string) { t.Error(message) })
	logger.Info("ping")
	data, err := os.ReadFile(filepath.Join(dir, FileName))
	if err != nil || !strings.HasSuffix(string(data), " INFO ping {}\n") {
		t.Errorf("log = %q, %v", data, err)
	}
}
