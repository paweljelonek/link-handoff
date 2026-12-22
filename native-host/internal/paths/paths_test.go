package paths

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/paweljelonek/link-handoff/native-host/internal/platform"
)

// fixtureFile is shared with the extension's tests in packages/core.
var fixtureFile = filepath.Join("..", "..", "..", "testdata", "install-layout.json")

type fixtureCase struct {
	Name     string            `json:"name"`
	Platform platform.Platform `json:"platform"`
	Dirs     struct {
		Home          string `json:"home"`
		XDGConfigHome string `json:"xdgConfigHome"`
		XDGDataHome   string `json:"xdgDataHome"`
		XDGStateHome  string `json:"xdgStateHome"`
		LocalAppData  string `json:"localAppData"`
	} `json:"dirs"`
	Layout struct {
		InstallDir string `json:"installDir"`
		BinaryPath string `json:"binaryPath"`
		LogDir     string `json:"logDir"`
	} `json:"layout"`
	Registrations map[string]struct {
		ManifestPath string  `json:"manifestPath"`
		RegistryKey  *string `json:"registryKey"`
	} `json:"registrations"`
}

func TestSharedInstallLayout(t *testing.T) {
	t.Parallel()
	data, err := os.ReadFile(fixtureFile)
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Cases []fixtureCase `json:"cases"`
	}
	if err := json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}
	if len(fixture.Cases) == 0 {
		t.Fatal("no cases")
	}
	for _, entry := range fixture.Cases {
		t.Run(entry.Name, func(t *testing.T) {
			t.Parallel()
			dirs := Dirs(entry.Dirs)
			got := InstallLayout(entry.Platform, dirs)
			if want := Layout(entry.Layout); got != want {
				t.Errorf("InstallLayout() = %+v, want %+v", got, want)
			}
			if len(entry.Registrations) != len(Browsers) {
				t.Errorf("fixture has %d browsers, host has %d", len(entry.Registrations), len(Browsers))
			}
			for id, want := range entry.Registrations {
				browser, ok := FindBrowser(id)
				if !ok {
					t.Fatalf("unknown browser %q", id)
				}
				got := HostRegistration(browser, entry.Platform, dirs)
				wantKey := ""
				if want.RegistryKey != nil {
					wantKey = *want.RegistryKey
				}
				if got.ManifestPath != want.ManifestPath || got.RegistryKey != wantKey {
					t.Errorf("HostRegistration(%s) = %+v, want %s %q", id, got, want.ManifestPath, wantKey)
				}
			}
		})
	}
}

func TestBrowsers(t *testing.T) {
	t.Parallel()
	if got := BrowserIDs(); !slices.Equal(got, []string{"edge"}) {
		t.Errorf("BrowserIDs() = %q", got)
	}
	if _, ok := FindBrowser("chrome"); ok {
		t.Error("FindBrowser(chrome) found a browser")
	}
}

func TestPathHelpers(t *testing.T) {
	t.Parallel()
	if got := Dir(platform.Windows, `C:\a\b\c.exe`); got != `C:\a\b` {
		t.Errorf("Dir() = %q", got)
	}
	if got := Dir(platform.Linux, "file"); got != "" {
		t.Errorf("Dir() = %q", got)
	}
	for path, want := range map[string]bool{`C:\x`: true, `c:\`: true, `C:x`: false, `\\server\x`: false, "": false} {
		if got := IsAbsoluteWindowsPath(path); got != want {
			t.Errorf("IsAbsoluteWindowsPath(%q) = %v", path, got)
		}
	}
}

func TestBuildManifest(t *testing.T) {
	t.Parallel()
	const first, second = "ijllemnldlcjjdehfbgepcheidlfendp", "abcdefghijklmnopabcdefghijklmnop"
	manifest, err := BuildManifest("/opt/host", []string{first, second, first})
	if err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(manifest)
	if err != nil {
		t.Fatal(err)
	}
	want := `{"name":"dev.jazzcat.link_handoff","description":"Link Handoff: opens links in the default browser",` +
		`"path":"/opt/host","type":"stdio","allowed_origins":["chrome-extension://` + first +
		`/","chrome-extension://` + second + `/"]}`
	if string(encoded) != want {
		t.Errorf("manifest = %s\nwant %s", encoded, want)
	}
}

func TestBuildManifestErrors(t *testing.T) {
	t.Parallel()
	tests := []struct {
		ids     []string
		message string
	}{
		{nil, "no extension id given"},
		{[]string{"ijllemnldlcjjdehfbgepcheidlfendq"}, "invalid extension id: ijllemnldlcjjdehfbgepcheidlfendq"},
		{[]string{"short"}, "invalid extension id: short"},
	}
	for _, tt := range tests {
		_, err := BuildManifest("/opt/host", tt.ids)
		var manifestError *ManifestError
		if !errors.As(err, &manifestError) || err.Error() != tt.message {
			t.Errorf("BuildManifest(%q) error = %v, want %q", tt.ids, err, tt.message)
		}
	}
}
