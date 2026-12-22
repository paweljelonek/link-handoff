// Package cli implements the installer commands: install, update, uninstall
// and status. Help text, messages and exit codes match the previous host.
package cli

import (
	"fmt"
	"io"
	"strings"

	"github.com/paweljelonek/link-handoff/native-host/internal/install"
	"github.com/paweljelonek/link-handoff/native-host/internal/paths"
)

// Exit codes.
const (
	ExitOK      = 0
	ExitFailure = 1
	// ExitUsage is EX_USAGE from sysexits.h.
	ExitUsage = 64
)

// Dependencies are the CLI's environment.
type Dependencies struct {
	install.Context
	Version string
	// ExecutablePath is the path of the running executable.
	ExecutablePath string
	// DefaultExtensionIDs are the extension ids built into this release.
	DefaultExtensionIDs []string
	Out                 io.Writer
	Err                 io.Writer
}

func usage() string {
	return `Usage: link-handoff-host <command> [options]

Commands:
  install     Install the native host for the current user and register it
  update      Replace an existing installation with this executable
  uninstall   Remove the registration and the installed executable (logs are kept)
  status      Show where the host is installed and registered

Options:
  --browser <id>        Browser to register with (repeatable; default: all supported: ` + strings.Join(paths.BrowserIDs(), ", ") + `)
  --extension-id <id>   Extension allowed to call the host (repeatable; default: built-in ids)
  --version             Print the version
  --help                Print this help
`
}

type options struct {
	browsers     []string
	extensionIDs []string
	version      bool
	help         bool
	positionals  []string
}

// parse reads arguments like Node's util.parseArgs in strict mode:
// --name value, --name=value, repeatable string options and -- to end options.
func parse(args []string) (options, error) {
	var parsed options
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == "--" {
			parsed.positionals = append(parsed.positionals, args[i+1:]...)
			break
		}
		if !strings.HasPrefix(arg, "-") || arg == "-" {
			parsed.positionals = append(parsed.positionals, arg)
			continue
		}
		name, value, hasValue := strings.Cut(arg, "=")
		switch name {
		case "--version", "--help":
			if hasValue {
				return options{}, fmt.Errorf("Option '%s' does not take an argument", name) //nolint:staticcheck // user-facing sentence
			}
			if name == "--version" {
				parsed.version = true
			} else {
				parsed.help = true
			}
		case "--browser", "--extension-id":
			if !hasValue {
				if i+1 >= len(args) {
					return options{}, fmt.Errorf("Option '%s <value>' argument missing", name) //nolint:staticcheck // user-facing sentence
				}
				i++
				value = args[i]
			}
			if name == "--browser" {
				parsed.browsers = append(parsed.browsers, value)
			} else {
				parsed.extensionIDs = append(parsed.extensionIDs, value)
			}
		default:
			return options{}, fmt.Errorf("Unknown option '%s'", name) //nolint:staticcheck // user-facing sentence
		}
	}
	return parsed, nil
}

var commands = []string{"install", "update", "uninstall", "status"}

func isCommand(value string) bool {
	for _, command := range commands {
		if command == value {
			return true
		}
	}
	return false
}

// Run runs an installer command and returns the process exit code.
func Run(args []string, deps Dependencies) int {
	parsed, err := parse(args)
	if err != nil {
		fmt.Fprintf(deps.Err, "%v\n\n%s", err, usage())
		return ExitUsage
	}
	if parsed.version {
		fmt.Fprintln(deps.Out, deps.Version)
		return ExitOK
	}
	if parsed.help || len(parsed.positionals) == 0 {
		fmt.Fprint(deps.Out, usage())
		if parsed.help {
			return ExitOK
		}
		return ExitUsage
	}
	command := parsed.positionals[0]
	if !isCommand(command) || len(parsed.positionals) > 1 {
		fmt.Fprintf(deps.Err, "Unknown command: %s\n\n%s", strings.Join(parsed.positionals, " "), usage())
		return ExitUsage
	}

	requested := parsed.browsers
	if requested == nil {
		requested = paths.BrowserIDs()
	}
	var browsers []paths.Browser
	var unknown []string
	for _, id := range requested {
		if browser, ok := paths.FindBrowser(id); ok {
			browsers = append(browsers, browser)
		} else {
			unknown = append(unknown, id)
		}
	}
	if len(unknown) > 0 {
		fmt.Fprintf(deps.Err, "Unsupported browser: %s\n", strings.Join(unknown, ", "))
		return ExitUsage
	}

	switch command {
	case "status":
		return status(browsers, deps)
	case "uninstall":
		return uninstall(browsers, deps)
	default:
		return installOrUpdate(command, browsers, parsed.extensionIDs, deps)
	}
}

func fail(deps Dependencies, err error) int {
	fmt.Fprintln(deps.Err, err)
	return ExitFailure
}

func status(browsers []paths.Browser, deps Dependencies) int {
	report, err := install.Status(browsers, deps.Context)
	if err != nil {
		return fail(deps, err)
	}
	state := "missing"
	if report.BinaryInstalled {
		state = "installed"
	}
	lines := []string{fmt.Sprintf("Executable: %s (%s)", report.BinaryPath, state)}
	allRegistered := true
	for _, browser := range report.Browsers {
		manifest := "not registered"
		switch {
		case browser.ManifestPointsToBinary:
			manifest = "registered"
		case browser.ManifestInstalled:
			manifest = "registered for another executable"
		}
		allRegistered = allRegistered && browser.ManifestPointsToBinary
		lines = append(lines, fmt.Sprintf("%s: %s (%s)", browser.Browser.Name, manifest, browser.ManifestPath))
		if browser.RegistryKey != "" {
			value := "(missing)"
			if browser.RegistryValueSet {
				value = browser.RegistryValue
			}
			lines = append(lines, fmt.Sprintf("  %s = %s", browser.RegistryKey, value))
		}
	}
	fmt.Fprintln(deps.Out, strings.Join(lines, "\n"))
	if report.BinaryInstalled && allRegistered {
		return ExitOK
	}
	return ExitFailure
}

func uninstall(browsers []paths.Browser, deps Dependencies) int {
	report, err := install.Uninstall(browsers, deps.ExecutablePath, deps.Context)
	if err != nil {
		return fail(deps, err)
	}
	lines := []string{paths.ProductName + " native host uninstalled."}
	for _, item := range report.Removed {
		lines = append(lines, "  removed "+item)
	}
	if report.BinaryLeftInPlace != "" {
		lines = append(lines, "  "+report.BinaryLeftInPlace+" is running; delete it after this command ends.")
	}
	fmt.Fprintln(deps.Out, strings.Join(lines, "\n"))
	return ExitOK
}

func installOrUpdate(command string, browsers []paths.Browser, extensionIDs []string, deps Dependencies) int {
	if extensionIDs == nil {
		extensionIDs = deps.DefaultExtensionIDs
	}
	options := install.Options{
		SourceBinary: deps.ExecutablePath,
		Browsers:     browsers,
		ExtensionIDs: extensionIDs,
	}
	run, verb := install.Install, "installed"
	if command == "update" {
		run, verb = install.Update, "updated"
	}
	report, err := run(options, deps.Context)
	if err != nil {
		return fail(deps, err)
	}
	lines := []string{fmt.Sprintf("%s native host %s: %s", paths.ProductName, verb, report.BinaryPath)}
	for _, registration := range report.Registrations {
		where := registration.ManifestPath
		if registration.RegistryKey != "" {
			where = registration.RegistryKey
		}
		lines = append(lines, fmt.Sprintf("  %s: %s", registration.Browser.Name, where))
	}
	lines = append(lines, "Restart the browser if it was running.")
	fmt.Fprintln(deps.Out, strings.Join(lines, "\n"))
	return ExitOK
}
