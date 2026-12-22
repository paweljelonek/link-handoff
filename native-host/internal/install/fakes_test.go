package install

import (
	"errors"
	"maps"
	"slices"
)

var errInjected = errors.New("injected failure")

// memoryFS keeps files in memory; failOn makes one operation fail.
type memoryFS struct {
	files  map[string]string
	dirs   []string
	failOn string
}

func newMemoryFS() *memoryFS {
	return &memoryFS{files: map[string]string{}}
}

func (f *memoryFS) fail(operation string) error {
	if f.failOn == operation {
		return errInjected
	}
	return nil
}

func (f *memoryFS) MkdirAll(dir string) error {
	f.dirs = append(f.dirs, dir)
	return f.fail("mkdir")
}

func (f *memoryFS) ReadText(path string) (string, bool, error) {
	if err := f.fail("read"); err != nil {
		return "", false, err
	}
	text, ok := f.files[path]
	return text, ok, nil
}

func (f *memoryFS) WriteText(path, text string) error {
	if err := f.fail("write"); err != nil {
		return err
	}
	f.files[path] = text
	return nil
}

func (f *memoryFS) CopyExecutable(from, to string) error {
	if err := f.fail("copy"); err != nil {
		return err
	}
	f.files[to] = "binary from " + from
	return nil
}

func (f *memoryFS) Exists(path string) (bool, error) {
	if err := f.fail("exists"); err != nil {
		return false, err
	}
	_, ok := f.files[path]
	return ok, nil
}

func (f *memoryFS) Remove(path string) (bool, error) {
	if err := f.fail("remove"); err != nil {
		return false, err
	}
	_, ok := f.files[path]
	delete(f.files, path)
	return ok, nil
}

func (f *memoryFS) paths() []string {
	return slices.Sorted(maps.Keys(f.files))
}

type memoryRegistry struct {
	values map[string]string
	failOn string
}

func newMemoryRegistry() *memoryRegistry {
	return &memoryRegistry{values: map[string]string{}}
}

func (r *memoryRegistry) SetDefault(key, value string) error {
	if r.failOn == "set" {
		return errInjected
	}
	r.values[key] = value
	return nil
}

func (r *memoryRegistry) GetDefault(key string) (string, bool, error) {
	if r.failOn == "get" {
		return "", false, errInjected
	}
	value, ok := r.values[key]
	return value, ok, nil
}

func (r *memoryRegistry) DeleteKey(key string) (bool, error) {
	if r.failOn == "delete" {
		return false, errInjected
	}
	_, ok := r.values[key]
	delete(r.values, key)
	return ok, nil
}
