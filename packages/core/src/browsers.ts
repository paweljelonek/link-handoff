import { err, ok, type Result } from './result.ts';

/** Name under which the native host is registered with browsers. */
export const NATIVE_HOST_NAME = 'dev.jazzcat.link_handoff';
export const NATIVE_HOST_DESCRIPTION = 'Link Handoff: opens links in the default browser';
/** Directory name used for installed files and logs. */
export const APP_DIR_NAME = 'link-handoff';
export const HOST_BINARY_BASENAME = 'link-handoff-host';

export const PLATFORMS = ['linux', 'darwin', 'win32'] as const;
export type Platform = (typeof PLATFORMS)[number];

export function isPlatform(value: string): value is Platform {
  return PLATFORMS.some((platform) => platform === value);
}

/**
 * Where a Chromium-based browser looks for per-user native messaging hosts.
 * Adding a browser means adding an entry here.
 */
export interface BrowserDefinition {
  readonly id: string;
  readonly name: string;
  /** Directory under `$XDG_CONFIG_HOME` (default `~/.config`). */
  readonly linuxConfigDir: string;
  /** Directory under `~/Library/Application Support`. */
  readonly darwinAppSupportDir: string;
  /** Key under `HKEY_CURRENT_USER` that holds `NativeMessagingHosts`. */
  readonly windowsRegistryKey: string;
}

export const BROWSERS = {
  edge: {
    id: 'edge',
    name: 'Microsoft Edge',
    linuxConfigDir: 'microsoft-edge',
    darwinAppSupportDir: 'Microsoft Edge',
    windowsRegistryKey: 'Software\\Microsoft\\Edge',
  },
} as const satisfies Readonly<Record<string, BrowserDefinition>>;

export type BrowserId = keyof typeof BROWSERS;

export function isBrowserId(value: string): value is BrowserId {
  return Object.hasOwn(BROWSERS, value);
}

const NATIVE_MESSAGING_HOSTS_DIR = 'NativeMessagingHosts';
const WINDOWS_USER_HIVE = 'HKCU';

/** Directories of the current user, as reported by the operating system. */
export interface UserDirectories {
  readonly home: string;
  /** `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_STATE_HOME` on Linux; used only when absolute. */
  readonly xdgConfigHome?: string | undefined;
  readonly xdgDataHome?: string | undefined;
  readonly xdgStateHome?: string | undefined;
  /** `%LOCALAPPDATA%` on Windows. */
  readonly localAppData?: string | undefined;
}

export function pathSeparator(platform: Platform): string {
  return platform === 'win32' ? '\\' : '/';
}

/** Joins path segments with the platform separator, without collapsing or resolving anything. */
export function joinPath(platform: Platform, ...segments: readonly string[]): string {
  return segments.join(pathSeparator(platform));
}

function isAbsolute(platform: Platform, path: string | undefined): path is string {
  if (path === undefined || path === '') {
    return false;
  }
  return platform === 'win32' ? /^[A-Za-z]:\\/.test(path) : path.startsWith('/');
}

function xdgDir(dirs: UserDirectories, value: string | undefined, fallback: string[]): string {
  return isAbsolute('linux', value) ? value : joinPath('linux', dirs.home, ...fallback);
}

function windowsLocalAppData(dirs: UserDirectories): string {
  return isAbsolute('win32', dirs.localAppData)
    ? dirs.localAppData
    : joinPath('win32', dirs.home, 'AppData', 'Local');
}

/** Where the installed host keeps its files on each platform. */
export interface InstallLayout {
  readonly installDir: string;
  readonly binaryPath: string;
  readonly logDir: string;
}

export function installLayout(platform: Platform, dirs: UserDirectories): InstallLayout {
  switch (platform) {
    case 'linux': {
      const installDir = joinPath(
        'linux',
        xdgDir(dirs, dirs.xdgDataHome, ['.local', 'share']),
        APP_DIR_NAME,
      );
      return {
        installDir,
        binaryPath: joinPath('linux', installDir, 'bin', HOST_BINARY_BASENAME),
        logDir: joinPath(
          'linux',
          xdgDir(dirs, dirs.xdgStateHome, ['.local', 'state']),
          APP_DIR_NAME,
        ),
      };
    }
    case 'darwin': {
      const installDir = joinPath(
        'darwin',
        dirs.home,
        'Library',
        'Application Support',
        APP_DIR_NAME,
      );
      return {
        installDir,
        binaryPath: joinPath('darwin', installDir, 'bin', HOST_BINARY_BASENAME),
        logDir: joinPath('darwin', dirs.home, 'Library', 'Logs', APP_DIR_NAME),
      };
    }
    case 'win32': {
      const installDir = joinPath('win32', windowsLocalAppData(dirs), APP_DIR_NAME);
      return {
        installDir,
        binaryPath: joinPath('win32', installDir, 'bin', `${HOST_BINARY_BASENAME}.exe`),
        logDir: joinPath('win32', installDir, 'logs'),
      };
    }
  }
}

/** How a browser finds the host manifest. */
export type HostRegistration =
  /** The manifest file itself is discovered in a well-known directory. */
  | { readonly kind: 'file'; readonly manifestPath: string }
  /** The manifest lives in the install directory; a registry value points at it. */
  | { readonly kind: 'registry'; readonly manifestPath: string; readonly registryKey: string };

export function hostRegistration(
  browser: BrowserDefinition,
  platform: Platform,
  dirs: UserDirectories,
): HostRegistration {
  const manifestFile = `${NATIVE_HOST_NAME}.json`;
  switch (platform) {
    case 'linux':
      return {
        kind: 'file',
        manifestPath: joinPath(
          'linux',
          xdgDir(dirs, dirs.xdgConfigHome, ['.config']),
          browser.linuxConfigDir,
          NATIVE_MESSAGING_HOSTS_DIR,
          manifestFile,
        ),
      };
    case 'darwin':
      return {
        kind: 'file',
        manifestPath: joinPath(
          'darwin',
          dirs.home,
          'Library',
          'Application Support',
          browser.darwinAppSupportDir,
          NATIVE_MESSAGING_HOSTS_DIR,
          manifestFile,
        ),
      };
    case 'win32':
      return {
        kind: 'registry',
        manifestPath: joinPath(
          'win32',
          installLayout('win32', dirs).installDir,
          'manifests',
          browser.id,
          manifestFile,
        ),
        registryKey: joinPath(
          'win32',
          WINDOWS_USER_HIVE,
          browser.windowsRegistryKey,
          NATIVE_MESSAGING_HOSTS_DIR,
          NATIVE_HOST_NAME,
        ),
      };
  }
}

/** Extension ids are 32 letters from `a` to `p` (a hex digest written with letters). */
export const EXTENSION_ID_PATTERN = /^[a-p]{32}$/;

/** Native host names: lower-case letters, digits, `_` and `.`; no leading, trailing or double dots. */
const HOST_NAME_PATTERN = /^[a-z0-9_]+(?:\.[a-z0-9_]+)*$/;

export function isValidNativeHostName(name: string): boolean {
  return HOST_NAME_PATTERN.test(name);
}

export interface HostManifest {
  readonly name: string;
  readonly description: string;
  readonly path: string;
  readonly type: 'stdio';
  readonly allowed_origins: readonly string[];
}

export type HostManifestError =
  | { readonly code: 'NO_EXTENSION_IDS' }
  | { readonly code: 'INVALID_EXTENSION_ID'; readonly id: string };

/** Builds the native messaging host manifest that lets only the given extensions call the host. */
export function buildHostManifest(
  hostPath: string,
  extensionIds: readonly string[],
): Result<HostManifest, HostManifestError> {
  if (extensionIds.length === 0) {
    return err({ code: 'NO_EXTENSION_IDS' });
  }
  const invalid = extensionIds.find((id) => !EXTENSION_ID_PATTERN.test(id));
  if (invalid !== undefined) {
    return err({ code: 'INVALID_EXTENSION_ID', id: invalid });
  }
  return ok({
    name: NATIVE_HOST_NAME,
    description: NATIVE_HOST_DESCRIPTION,
    path: hostPath,
    type: 'stdio',
    allowed_origins: [...new Set(extensionIds)].map((id) => `chrome-extension://${id}/`),
  });
}
