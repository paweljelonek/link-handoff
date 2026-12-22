import type { Platform } from '@link-handoff/core';

export interface OpenCommand {
  readonly command: string;
  readonly args: readonly string[];
}

export type Environment = Readonly<Record<string, string | undefined>>;

const MACOS_OPEN = '/usr/bin/open';
const LINUX_OPEN = 'xdg-open';
const DEFAULT_WINDOWS_ROOT = 'C:\\Windows';
const WINDOWS_ABSOLUTE_PATH = /^[A-Za-z]:\\/;

/**
 * Variables the browser's launcher sets for itself. Passed on, they can make
 * another browser believe it was started as this one.
 */
export const BROWSER_ONLY_VARIABLES: readonly string[] = ['CHROME_DESKTOP', 'CHROME_WRAPPER'];

function windowsRoot(env: Environment): string {
  const root = env['SystemRoot'];
  return root !== undefined && WINDOWS_ABSOLUTE_PATH.test(root) ? root : DEFAULT_WINDOWS_ROOT;
}

/**
 * The command that opens a URL in the default browser, run without a shell:
 *
 * - Linux: `xdg-open <url>`.
 * - macOS: `/usr/bin/open <url>`.
 * - Windows: `rundll32.exe url.dll,FileProtocolHandler <url>`, which calls
 *   ShellExecute for the URL's protocol. Unlike `cmd /c start` it does not
 *   interpret `&`, `|`, `^` or `%`.
 *
 * The URL is a normalised serialization without spaces or quotes, so it
 * stays a single argument on every platform.
 */
export function openCommand(platform: Platform, url: string, env: Environment): OpenCommand {
  switch (platform) {
    case 'linux':
      return { command: LINUX_OPEN, args: [url] };
    case 'darwin':
      return { command: MACOS_OPEN, args: [url] };
    case 'win32':
      return {
        command: `${windowsRoot(env)}\\System32\\rundll32.exe`,
        args: ['url.dll,FileProtocolHandler', url],
      };
  }
}

/** The environment for the opener process: inherited, minus browser-specific variables. */
export function childEnvironment(env: Environment): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && !BROWSER_ONLY_VARIABLES.includes(key)) {
      result[key] = value;
    }
  }
  return result;
}
