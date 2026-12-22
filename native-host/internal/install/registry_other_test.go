//go:build !windows

package install

import "testing"

func TestUnavailableRegistry(t *testing.T) {
	t.Parallel()
	registry := SystemRegistry()
	if err := registry.SetDefault("HKCU\\x", "y"); err == nil {
		t.Error("SetDefault succeeded")
	}
	if _, ok, err := registry.GetDefault("HKCU\\x"); ok || err != nil {
		t.Errorf("GetDefault() = %v, %v", ok, err)
	}
	if deleted, err := registry.DeleteKey("HKCU\\x"); deleted || err != nil {
		t.Errorf("DeleteKey() = %v, %v", deleted, err)
	}
}
