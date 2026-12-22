import {
  BROWSERS,
  buildHostManifest,
  err,
  hostRegistration,
  installLayout,
  ok,
  pathSeparator,
  type BrowserId,
  type HostManifestError,
  type Platform,
  type Result,
  type UserDirectories,
} from '@link-handoff/core';

/** File operations used by the installer, injectable for tests. */
export interface InstallFileSystem {
  mkdir(path: string): Promise<void>;
  readText(path: string): Promise<string | null>;
  writeText(path: string, text: string): Promise<void>;
  /** Copies a file and makes the copy executable. */
  copyExecutable(from: string, to: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  /** Removes a file; resolves to `false` when it did not exist. */
  remove(path: string): Promise<boolean>;
}

/** Default values of keys under HKEY_CURRENT_USER (Windows only). */
export interface Registry {
  setDefault(key: string, value: string): Promise<void>;
  getDefault(key: string): Promise<string | null>;
  /** Deletes a key; resolves to `false` when it did not exist. */
  deleteKey(key: string): Promise<boolean>;
}

export interface InstallContext {
  readonly platform: Platform;
  readonly dirs: UserDirectories;
  readonly fs: InstallFileSystem;
  readonly registry: Registry;
}

export type InstallError =
  | { readonly code: 'MANIFEST_INVALID'; readonly cause: HostManifestError }
  | { readonly code: 'NOT_INSTALLED'; readonly binaryPath: string }
  | { readonly code: 'IO_FAILED'; readonly message: string };

export interface Registration {
  readonly browser: BrowserId;
  readonly manifestPath: string;
  readonly registryKey: string | null;
}

export interface InstallReport {
  readonly binaryPath: string;
  readonly registrations: readonly Registration[];
}

export interface InstallOptions {
  /** The executable to install, normally the one running the command. */
  readonly sourceBinary: string;
  readonly browsers: readonly BrowserId[];
  readonly extensionIds: readonly string[];
}

/** Indentation of written manifests, for people who open them. */
const MANIFEST_INDENT = 2;

function parentDir(platform: Platform, path: string): string {
  return path.slice(0, path.lastIndexOf(pathSeparator(platform)));
}

function registrationFor(browser: BrowserId, ctx: InstallContext): Registration {
  const registration = hostRegistration(BROWSERS[browser], ctx.platform, ctx.dirs);
  return {
    browser,
    manifestPath: registration.manifestPath,
    registryKey: registration.kind === 'registry' ? registration.registryKey : null,
  };
}

async function guard<T>(operation: () => Promise<T>): Promise<Result<T, InstallError>> {
  try {
    return ok(await operation());
  } catch (error: unknown) {
    return err({
      code: 'IO_FAILED',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Installs the host for the current user: copies the executable to the
 * per-user install directory and registers it with each browser. Running it
 * again overwrites the previous installation.
 */
export async function install(
  options: InstallOptions,
  ctx: InstallContext,
): Promise<Result<InstallReport, InstallError>> {
  const { binaryPath } = installLayout(ctx.platform, ctx.dirs);
  const manifest = buildHostManifest(binaryPath, options.extensionIds);
  if (!manifest.ok) {
    return err({ code: 'MANIFEST_INVALID', cause: manifest.error });
  }
  const manifestText = `${JSON.stringify(manifest.value, null, MANIFEST_INDENT)}\n`;
  const registrations = options.browsers.map((browser) => registrationFor(browser, ctx));

  return guard(async () => {
    if (options.sourceBinary !== binaryPath) {
      await ctx.fs.mkdir(parentDir(ctx.platform, binaryPath));
      await ctx.fs.copyExecutable(options.sourceBinary, binaryPath);
    }
    for (const registration of registrations) {
      await ctx.fs.mkdir(parentDir(ctx.platform, registration.manifestPath));
      await ctx.fs.writeText(registration.manifestPath, manifestText);
      if (registration.registryKey !== null) {
        await ctx.registry.setDefault(registration.registryKey, registration.manifestPath);
      }
    }
    return { binaryPath, registrations };
  });
}

/** Like `install`, but only when the host is already installed. */
export async function update(
  options: InstallOptions,
  ctx: InstallContext,
): Promise<Result<InstallReport, InstallError>> {
  const { binaryPath } = installLayout(ctx.platform, ctx.dirs);
  const installed = await guard(() => ctx.fs.exists(binaryPath));
  if (!installed.ok) {
    return installed;
  }
  if (!installed.value) {
    return err({ code: 'NOT_INSTALLED', binaryPath });
  }
  return install(options, ctx);
}

export interface UninstallReport {
  readonly removed: readonly string[];
  /** Set when the running executable is the installed one and Windows keeps it locked. */
  readonly binaryLeftInPlace: string | null;
}

/** Removes the registrations and the installed executable. Logs are kept. */
export async function uninstall(
  browsers: readonly BrowserId[],
  runningBinary: string,
  ctx: InstallContext,
): Promise<Result<UninstallReport, InstallError>> {
  const { binaryPath } = installLayout(ctx.platform, ctx.dirs);
  return guard(async () => {
    const removed: string[] = [];
    for (const browser of browsers) {
      const registration = registrationFor(browser, ctx);
      if (
        registration.registryKey !== null &&
        (await ctx.registry.deleteKey(registration.registryKey))
      ) {
        removed.push(registration.registryKey);
      }
      if (await ctx.fs.remove(registration.manifestPath)) {
        removed.push(registration.manifestPath);
      }
    }
    // Windows cannot delete a running executable.
    if (ctx.platform === 'win32' && runningBinary === binaryPath) {
      return { removed, binaryLeftInPlace: binaryPath };
    }
    if (await ctx.fs.remove(binaryPath)) {
      removed.push(binaryPath);
    }
    return { removed, binaryLeftInPlace: null };
  });
}

export interface BrowserStatus extends Registration {
  readonly manifestInstalled: boolean;
  /** Whether the manifest points at the installed executable. */
  readonly manifestPointsToBinary: boolean;
  /** Registry value, on Windows; `null` when the key is missing. */
  readonly registryValue: string | null;
}

export interface StatusReport {
  readonly binaryPath: string;
  readonly binaryInstalled: boolean;
  readonly browsers: readonly BrowserStatus[];
}

function manifestPath(text: string | null): string | null {
  if (text === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' &&
      parsed !== null &&
      'path' in parsed &&
      typeof parsed.path === 'string'
      ? parsed.path
      : null;
  } catch {
    return null;
  }
}

export async function status(
  browsers: readonly BrowserId[],
  ctx: InstallContext,
): Promise<Result<StatusReport, InstallError>> {
  const { binaryPath } = installLayout(ctx.platform, ctx.dirs);
  return guard(async () => {
    const results: BrowserStatus[] = [];
    for (const browser of browsers) {
      const registration = registrationFor(browser, ctx);
      const text = await ctx.fs.readText(registration.manifestPath);
      results.push({
        ...registration,
        manifestInstalled: text !== null,
        manifestPointsToBinary: manifestPath(text) === binaryPath,
        registryValue:
          registration.registryKey === null
            ? null
            : await ctx.registry.getDefault(registration.registryKey),
      });
    }
    return { binaryPath, binaryInstalled: await ctx.fs.exists(binaryPath), browsers: results };
  });
}
