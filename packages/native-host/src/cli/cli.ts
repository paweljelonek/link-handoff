import {
  BROWSERS,
  PRODUCT_NAME,
  isBrowserId,
  type BrowserId,
  type HostManifestError,
} from '@link-handoff/core';
import { parseArgs } from 'node:util';
import {
  install,
  status,
  uninstall,
  update,
  type InstallContext,
  type InstallError,
  type InstallReport,
} from '../install/installer.ts';

export const EXIT_OK = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 64;

export interface CliDependencies extends InstallContext {
  readonly version: string;
  /** Path of the running executable. */
  readonly executablePath: string;
  /** Whether the running program is the single executable (not `node host.cjs`). */
  readonly isSingleExecutable: boolean;
  /** Extension ids built into this release. */
  readonly defaultExtensionIds: readonly string[];
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

const USAGE = `Usage: link-handoff-host <command> [options]

Commands:
  install     Install the native host for the current user and register it
  update      Replace an existing installation with this executable
  uninstall   Remove the registration and the installed executable (logs are kept)
  status      Show where the host is installed and registered

Options:
  --browser <id>        Browser to register with (repeatable; default: all supported: ${Object.keys(BROWSERS).join(', ')})
  --extension-id <id>   Extension allowed to call the host (repeatable; default: built-in ids)
  --version             Print the version
  --help                Print this help
`;

type Command = 'install' | 'update' | 'uninstall' | 'status';
const COMMANDS: readonly Command[] = ['install', 'update', 'uninstall', 'status'];

function isCommand(value: string | undefined): value is Command {
  return COMMANDS.some((command) => command === value);
}

function describeManifestError(error: HostManifestError): string {
  return error.code === 'NO_EXTENSION_IDS'
    ? 'no extension id given'
    : `invalid extension id: ${error.id}`;
}

function describeError(error: InstallError): string {
  switch (error.code) {
    case 'MANIFEST_INVALID':
      return `Cannot build the host manifest: ${describeManifestError(error.cause)}`;
    case 'NOT_INSTALLED':
      return `${PRODUCT_NAME} is not installed (${error.binaryPath} not found). Use "install".`;
    case 'IO_FAILED':
      return `Installation failed: ${error.message}`;
  }
}

function describeInstall(report: InstallReport, verb: string): string {
  const lines = [`${PRODUCT_NAME} native host ${verb}: ${report.binaryPath}`];
  for (const registration of report.registrations) {
    const where = registration.registryKey ?? registration.manifestPath;
    lines.push(`  ${BROWSERS[registration.browser].name}: ${where}`);
  }
  lines.push('Restart the browser if it was running.');
  return `${lines.join('\n')}\n`;
}

/** Runs an installer command; returns the process exit code. */
export async function runCli(args: readonly string[], deps: CliDependencies): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: {
        browser: { type: 'string', multiple: true },
        'extension-id': { type: 'string', multiple: true },
        version: { type: 'boolean' },
        help: { type: 'boolean' },
      },
    });
  } catch (error: unknown) {
    deps.err(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return EXIT_USAGE;
  }
  const { values, positionals } = parsed;

  if (values.version === true) {
    deps.out(`${deps.version}\n`);
    return EXIT_OK;
  }
  const [command, ...extra] = positionals;
  if (values.help === true || command === undefined) {
    deps.out(USAGE);
    return values.help === true ? EXIT_OK : EXIT_USAGE;
  }
  if (!isCommand(command) || extra.length > 0) {
    deps.err(`Unknown command: ${positionals.join(' ')}\n\n${USAGE}`);
    return EXIT_USAGE;
  }

  const requested = values.browser ?? Object.keys(BROWSERS);
  const unknown = requested.filter((id) => !isBrowserId(id));
  if (unknown.length > 0) {
    deps.err(`Unsupported browser: ${unknown.join(', ')}\n`);
    return EXIT_USAGE;
  }
  const browsers = requested.filter(isBrowserId) satisfies BrowserId[];

  if (command === 'status') {
    const report = await status(browsers, deps);
    if (!report.ok) {
      deps.err(`${describeError(report.error)}\n`);
      return EXIT_FAILURE;
    }
    const { binaryPath, binaryInstalled } = report.value;
    const lines = [`Executable: ${binaryPath} (${binaryInstalled ? 'installed' : 'missing'})`];
    for (const browser of report.value.browsers) {
      const manifest = browser.manifestInstalled
        ? browser.manifestPointsToBinary
          ? 'registered'
          : 'registered for another executable'
        : 'not registered';
      lines.push(`${BROWSERS[browser.browser].name}: ${manifest} (${browser.manifestPath})`);
      if (browser.registryKey !== null) {
        lines.push(`  ${browser.registryKey} = ${browser.registryValue ?? '(missing)'}`);
      }
    }
    deps.out(`${lines.join('\n')}\n`);
    return binaryInstalled && report.value.browsers.every((b) => b.manifestPointsToBinary)
      ? EXIT_OK
      : EXIT_FAILURE;
  }

  if (command === 'uninstall') {
    const report = await uninstall(browsers, deps.executablePath, deps);
    if (!report.ok) {
      deps.err(`${describeError(report.error)}\n`);
      return EXIT_FAILURE;
    }
    const removed = report.value.removed.map((item) => `  removed ${item}`);
    const left =
      report.value.binaryLeftInPlace === null
        ? []
        : [`  ${report.value.binaryLeftInPlace} is running; delete it after this command ends.`];
    deps.out(`${[`${PRODUCT_NAME} native host uninstalled.`, ...removed, ...left].join('\n')}\n`);
    return EXIT_OK;
  }

  if (!deps.isSingleExecutable) {
    deps.err(`Run "${command}" from the built link-handoff-host executable.\n`);
    return EXIT_USAGE;
  }
  const options = {
    sourceBinary: deps.executablePath,
    browsers,
    extensionIds: values['extension-id'] ?? deps.defaultExtensionIds,
  };
  const report = command === 'install' ? await install(options, deps) : await update(options, deps);
  if (!report.ok) {
    deps.err(`${describeError(report.error)}\n`);
    return EXIT_FAILURE;
  }
  deps.out(describeInstall(report.value, command === 'install' ? 'installed' : 'updated'));
  return EXIT_OK;
}
