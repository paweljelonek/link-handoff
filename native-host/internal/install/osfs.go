package install

import (
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
)

const (
	dirMode        fs.FileMode = 0o755
	manifestMode   fs.FileMode = 0o644
	executableMode fs.FileMode = 0o755
)

// OSFileSystem is the real file system.
type OSFileSystem struct{}

// MkdirAll creates a directory and its parents.
func (OSFileSystem) MkdirAll(dir string) error {
	return os.MkdirAll(dir, dirMode) //nolint:gosec // browsers must be able to read the manifest directory
}

// ReadText reads a text file.
func (OSFileSystem) ReadText(path string) (string, bool, error) {
	data, err := os.ReadFile(path) //nolint:gosec // paths come from the install layout
	if errors.Is(err, fs.ErrNotExist) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	return string(data), true, nil
}

// WriteText writes a text file readable by the browser.
func (OSFileSystem) WriteText(path, text string) error {
	if err := os.WriteFile(path, []byte(text), manifestMode); err != nil { //nolint:gosec // browsers must read the manifest
		return err
	}
	// WriteFile keeps the mode of an existing file; set it explicitly.
	return os.Chmod(path, manifestMode) //nolint:gosec // browsers must read the manifest
}

// CopyExecutable copies through a temporary file in the target directory,
// so an interrupted copy never leaves a truncated executable behind.
func (OSFileSystem) CopyExecutable(from, to string) (err error) {
	if same, sameErr := sameFile(from, to); sameErr != nil || same {
		return sameErr
	}
	source, err := os.Open(from) //nolint:gosec // the running executable
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, source.Close()) }()

	temporary, err := os.CreateTemp(filepath.Dir(to), filepath.Base(to)+".*.tmp")
	if err != nil {
		return err
	}
	committed := false
	defer func() {
		if !committed {
			err = errors.Join(err, os.Remove(temporary.Name()))
		}
	}()
	if _, err := io.Copy(temporary, source); err != nil {
		return errors.Join(err, temporary.Close())
	}
	if err := temporary.Chmod(executableMode); err != nil {
		return errors.Join(err, temporary.Close())
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	if err := os.Rename(temporary.Name(), to); err != nil {
		return err
	}
	committed = true
	return nil
}

func sameFile(a, b string) (bool, error) {
	first, err := os.Stat(a)
	if err != nil {
		return false, err
	}
	second, err := os.Stat(b)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return os.SameFile(first, second), nil
}

// Exists tells whether a file exists.
func (OSFileSystem) Exists(path string) (bool, error) {
	_, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	return err == nil, err
}

// Remove deletes a file.
func (OSFileSystem) Remove(path string) (bool, error) {
	err := os.Remove(path)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	return err == nil, err
}
