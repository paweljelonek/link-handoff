//go:build windows

package install

import (
	"strconv"
	"testing"
	"time"
)

// Uses a throwaway key under HKCU\Software\link-handoff-test.
func TestWindowsRegistry(t *testing.T) {
	registry := SystemRegistry()
	parent := `HKCU\Software\link-handoff-test`
	key := parent + `\` + strconv.FormatInt(time.Now().UnixNano(), 10)
	t.Cleanup(func() {
		_, _ = registry.DeleteKey(key)
		_, _ = registry.DeleteKey(parent)
	})
	if _, ok, err := registry.GetDefault(key); ok || err != nil {
		t.Fatalf("GetDefault(missing) = %v, %v", ok, err)
	}
	if err := registry.SetDefault(key, `C:\x\manifest.json`); err != nil {
		t.Fatal(err)
	}
	if value, ok, err := registry.GetDefault(key); value != `C:\x\manifest.json` || !ok || err != nil {
		t.Fatalf("GetDefault() = %q, %v, %v", value, ok, err)
	}
	if deleted, err := registry.DeleteKey(key); !deleted || err != nil {
		t.Fatalf("DeleteKey() = %v, %v", deleted, err)
	}
	if deleted, err := registry.DeleteKey(key); deleted || err != nil {
		t.Fatalf("DeleteKey(missing) = %v, %v", deleted, err)
	}
	for _, bad := range []string{`HKLM\Software\x`, `HKCU\`} {
		if err := registry.SetDefault(bad, "x"); err == nil {
			t.Errorf("SetDefault(%q) succeeded", bad)
		}
		if _, _, err := registry.GetDefault(bad); err == nil {
			t.Errorf("GetDefault(%q) succeeded", bad)
		}
		if _, err := registry.DeleteKey(bad); err == nil {
			t.Errorf("DeleteKey(%q) succeeded", bad)
		}
	}
}
