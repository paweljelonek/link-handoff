//go:build !linkhandoff_test

package opener

// FromTestEnvironment never returns an opener in release builds.
func FromTestEnvironment(func(string) string) (interface{ Open(string) error }, bool) {
	return nil, false
}
