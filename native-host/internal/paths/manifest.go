package paths

import "regexp"

// extensionIDPattern: 32 letters from a to p (a hex digest written with letters).
var extensionIDPattern = regexp.MustCompile(`^[a-p]{32}$`)

// Manifest is the native messaging host manifest. Field order matches the
// extension's buildHostManifest.
type Manifest struct {
	Name           string   `json:"name"`
	Description    string   `json:"description"`
	Path           string   `json:"path"`
	Type           string   `json:"type"`
	AllowedOrigins []string `json:"allowed_origins"`
}

// ManifestError explains why no manifest can be built.
type ManifestError struct {
	// InvalidID is the first invalid id; empty when no id was given at all.
	InvalidID string
}

func (e *ManifestError) Error() string {
	if e.InvalidID == "" {
		return "no extension id given"
	}
	return "invalid extension id: " + e.InvalidID
}

// BuildManifest builds the manifest that lets only the given extensions call the host.
func BuildManifest(hostPath string, extensionIDs []string) (Manifest, error) {
	if len(extensionIDs) == 0 {
		return Manifest{}, &ManifestError{}
	}
	origins := make([]string, 0, len(extensionIDs))
	seen := make(map[string]bool, len(extensionIDs))
	for _, id := range extensionIDs {
		if !extensionIDPattern.MatchString(id) {
			return Manifest{}, &ManifestError{InvalidID: id}
		}
		if !seen[id] {
			seen[id] = true
			origins = append(origins, "chrome-extension://"+id+"/")
		}
	}
	return Manifest{
		Name:           NativeHostName,
		Description:    NativeHostDescription,
		Path:           hostPath,
		Type:           "stdio",
		AllowedOrigins: origins,
	}, nil
}
