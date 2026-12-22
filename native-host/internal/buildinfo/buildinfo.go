// Package buildinfo holds values stamped into the executable at build time.
package buildinfo

import "strings"

// Set with -ldflags "-X .../buildinfo.version=... -X .../buildinfo.extensionIDs=...".
var (
	version      = "0.0.0-dev"
	extensionIDs = ""
)

// Version is the release version of this executable.
func Version() string {
	return version
}

// ExtensionIDs returns the extension ids allowed by default, in build order.
func ExtensionIDs() []string {
	return SplitIDs(extensionIDs)
}

// SplitIDs splits a comma-separated list, dropping empty entries. The ids
// themselves are validated where the host manifest is built.
func SplitIDs(list string) []string {
	ids := []string{}
	for id := range strings.SplitSeq(list, ",") {
		if trimmed := strings.TrimSpace(id); trimmed != "" {
			ids = append(ids, trimmed)
		}
	}
	return ids
}
