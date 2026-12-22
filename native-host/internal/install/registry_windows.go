//go:build windows

package install

import (
	"errors"
	"fmt"
	"strings"

	"golang.org/x/sys/windows/registry"
)

const currentUserPrefix = `HKCU\`

// SystemRegistry returns HKEY_CURRENT_USER through the Windows registry API.
func SystemRegistry() Registry {
	return windowsRegistry{}
}

type windowsRegistry struct{}

func subkey(key string) (string, error) {
	path, ok := strings.CutPrefix(key, currentUserPrefix)
	if !ok || path == "" {
		return "", fmt.Errorf("not a key under HKCU: %s", key)
	}
	return path, nil
}

func (windowsRegistry) SetDefault(key, value string) error {
	path, err := subkey(key)
	if err != nil {
		return err
	}
	handle, _, err := registry.CreateKey(registry.CURRENT_USER, path, registry.SET_VALUE)
	if err != nil {
		return fmt.Errorf("create %s: %w", key, err)
	}
	return errors.Join(handle.SetStringValue("", value), handle.Close())
}

func (windowsRegistry) GetDefault(key string) (string, bool, error) {
	path, err := subkey(key)
	if err != nil {
		return "", false, err
	}
	handle, err := registry.OpenKey(registry.CURRENT_USER, path, registry.QUERY_VALUE)
	if errors.Is(err, registry.ErrNotExist) {
		return "", false, nil
	}
	if err != nil {
		return "", false, fmt.Errorf("open %s: %w", key, err)
	}
	value, _, err := handle.GetStringValue("")
	closeErr := handle.Close()
	if errors.Is(err, registry.ErrNotExist) {
		return "", false, closeErr
	}
	if err != nil {
		return "", false, errors.Join(fmt.Errorf("read %s: %w", key, err), closeErr)
	}
	return value, true, closeErr
}

func (windowsRegistry) DeleteKey(key string) (bool, error) {
	path, err := subkey(key)
	if err != nil {
		return false, err
	}
	err = registry.DeleteKey(registry.CURRENT_USER, path)
	if errors.Is(err, registry.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("delete %s: %w", key, err)
	}
	return true, nil
}
