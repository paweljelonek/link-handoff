package install

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestOSFileSystem(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	fs := OSFileSystem{}
	source := filepath.Join(dir, "source")
	if err := os.WriteFile(source, []byte("program"), 0o600); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(dir, "bin", "host")
	if err := fs.MkdirAll(filepath.Dir(target)); err != nil {
		t.Fatal(err)
	}
	for range 2 { // the second copy replaces the first
		if err := fs.CopyExecutable(source, target); err != nil {
			t.Fatal(err)
		}
	}
	if data, err := os.ReadFile(target); err != nil || string(data) != "program" {
		t.Fatalf("copy = %q, %v", data, err)
	}
	if err := fs.CopyExecutable(target, target); err != nil {
		t.Errorf("copy onto itself: %v", err)
	}
	if entries, _ := os.ReadDir(filepath.Dir(target)); len(entries) != 1 {
		t.Errorf("leftover files: %v", entries)
	}
	if runtime.GOOS != "windows" {
		if info, _ := os.Stat(target); info.Mode().Perm() != 0o755 {
			t.Errorf("mode = %v", info.Mode())
		}
	}
	if err := fs.CopyExecutable(filepath.Join(dir, "missing"), target); err == nil {
		t.Error("copying a missing file succeeded")
	}
	if err := fs.CopyExecutable(source, filepath.Join(dir, "nowhere", "host")); err == nil {
		t.Error("copying into a missing directory succeeded")
	}

	manifest := filepath.Join(dir, "m.json")
	if _, ok, err := fs.ReadText(manifest); ok || err != nil {
		t.Errorf("ReadText(missing) = %v, %v", ok, err)
	}
	if err := fs.WriteText(manifest, "{}\n"); err != nil {
		t.Fatal(err)
	}
	if text, ok, err := fs.ReadText(manifest); text != "{}\n" || !ok || err != nil {
		t.Errorf("ReadText() = %q, %v, %v", text, ok, err)
	}
	if _, _, err := fs.ReadText(dir); err == nil {
		t.Error("reading a directory succeeded")
	}
	if err := fs.WriteText(filepath.Join(dir, "nowhere", "m.json"), "x"); err == nil {
		t.Error("writing into a missing directory succeeded")
	}
	if exists, err := fs.Exists(manifest); !exists || err != nil {
		t.Errorf("Exists() = %v, %v", exists, err)
	}
	if removed, err := fs.Remove(manifest); !removed || err != nil {
		t.Errorf("Remove() = %v, %v", removed, err)
	}
	if removed, err := fs.Remove(manifest); removed || err != nil {
		t.Errorf("Remove(missing) = %v, %v", removed, err)
	}
	if exists, err := fs.Exists(manifest); exists || err != nil {
		t.Errorf("Exists(missing) = %v, %v", exists, err)
	}
	if _, err := fs.Remove(filepath.Dir(target)); err == nil {
		t.Error("removing a non-empty directory succeeded")
	}
}
