//go:build !windows

package install

import "errors"

// SystemRegistry returns the registry of this system; only Windows has one.
func SystemRegistry() Registry {
	return unavailableRegistry{}
}

// unavailableRegistry stands in where there is no registry; the installer
// never needs it there.
type unavailableRegistry struct{}

func (unavailableRegistry) SetDefault(string, string) error {
	return errors.New("the registry exists only on Windows")
}

func (unavailableRegistry) GetDefault(string) (string, bool, error) {
	return "", false, nil
}

func (unavailableRegistry) DeleteKey(string) (bool, error) {
	return false, nil
}
