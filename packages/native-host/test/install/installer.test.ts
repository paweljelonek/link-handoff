import type { Platform, UserDirectories } from '@link-handoff/core';
import { describe, expect, it } from 'vitest';
import {
  install,
  status,
  uninstall,
  update,
  type InstallContext,
} from '../../src/install/installer.ts';
import { MemoryInstallFileSystem, MemoryRegistry } from './fakes.ts';

const DEV_ID = 'ijllemnldlcjjdehfbgepcheidlfendp';
const DIRS: Record<Platform, UserDirectories> = {
  linux: { home: '/home/ada' },
  darwin: { home: '/Users/ada' },
  win32: { home: 'C:\\Users\\ada', localAppData: 'C:\\Users\\ada\\AppData\\Local' },
};
const LINUX_BINARY = '/home/ada/.local/share/link-handoff/bin/link-handoff-host';
const LINUX_MANIFEST =
  '/home/ada/.config/microsoft-edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json';
const WINDOWS_BINARY = 'C:\\Users\\ada\\AppData\\Local\\link-handoff\\bin\\link-handoff-host.exe';
const WINDOWS_MANIFEST =
  'C:\\Users\\ada\\AppData\\Local\\link-handoff\\manifests\\edge\\dev.jazzcat.link_handoff.json';
const WINDOWS_KEY =
  'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\dev.jazzcat.link_handoff';

function context(platform: Platform) {
  const fs = new MemoryInstallFileSystem();
  const registry = new MemoryRegistry();
  const ctx: InstallContext = { platform, dirs: DIRS[platform], fs, registry };
  return { fs, registry, ctx };
}

const options = {
  sourceBinary: '/tmp/download/host',
  browsers: ['edge'] as const,
  extensionIds: [DEV_ID],
};

describe('install', () => {
  it('copies the executable and writes the Edge manifest on Linux', async () => {
    const { fs, registry, ctx } = context('linux');

    const result = await install(options, ctx);

    expect(result).toEqual({
      ok: true,
      value: {
        binaryPath: LINUX_BINARY,
        registrations: [{ browser: 'edge', manifestPath: LINUX_MANIFEST, registryKey: null }],
      },
    });
    expect(fs.executables).toEqual(new Set([LINUX_BINARY]));
    expect(JSON.parse(fs.files.get(LINUX_MANIFEST) ?? '')).toEqual({
      name: 'dev.jazzcat.link_handoff',
      description: 'Link Handoff: opens links in the default browser',
      path: LINUX_BINARY,
      type: 'stdio',
      allowed_origins: [`chrome-extension://${DEV_ID}/`],
    });
    expect(fs.dirs).toEqual(
      new Set([
        '/home/ada/.local/share/link-handoff/bin',
        '/home/ada/.config/microsoft-edge/NativeMessagingHosts',
      ]),
    );
    expect(registry.values.size).toBe(0);
  });

  it('writes the manifest to Application Support on macOS', async () => {
    const { fs, ctx } = context('darwin');
    await install(options, ctx);
    expect([...fs.files.keys()]).toContain(
      '/Users/ada/Library/Application Support/Microsoft Edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json',
    );
  });

  it('registers the manifest under HKCU on Windows', async () => {
    const { fs, registry, ctx } = context('win32');

    await install({ ...options, sourceBinary: 'C:\\Downloads\\host.exe' }, ctx);

    expect(fs.executables).toEqual(new Set([WINDOWS_BINARY]));
    expect(registry.values).toEqual(new Map([[WINDOWS_KEY, WINDOWS_MANIFEST]]));
    expect(JSON.parse(fs.files.get(WINDOWS_MANIFEST) ?? '')).toEqual(
      expect.objectContaining({ path: WINDOWS_BINARY }),
    );
  });

  it('does not copy the executable onto itself', async () => {
    const { fs, ctx } = context('linux');
    await install({ ...options, sourceBinary: LINUX_BINARY }, ctx);
    expect(fs.executables.size).toBe(0);
  });

  it('is idempotent', async () => {
    const { fs, ctx } = context('linux');
    await install(options, ctx);
    const first = new Map(fs.files);
    await install(options, ctx);
    expect(fs.files).toEqual(first);
  });

  it('rejects invalid extension ids before touching the system', async () => {
    const { fs, ctx } = context('linux');
    const result = await install({ ...options, extensionIds: ['nope'] }, ctx);
    expect(result).toEqual({
      ok: false,
      error: { code: 'MANIFEST_INVALID', cause: { code: 'INVALID_EXTENSION_ID', id: 'nope' } },
    });
    expect(fs.files.size).toBe(0);
  });

  it('reports file system failures', async () => {
    const { fs, ctx } = context('linux');
    fs.failOn = 'NativeMessagingHosts';
    const result = await install(options, ctx);
    expect(result).toEqual({
      ok: false,
      error: { code: 'IO_FAILED', message: `EACCES: ${LINUX_MANIFEST}` },
    });
  });

  it('reports failures that are not errors', async () => {
    const { fs, ctx } = context('linux');
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- non-Error rejection on purpose
    fs.writeText = () => Promise.reject('disk full');
    const result = await install(options, ctx);
    expect(result).toEqual({ ok: false, error: { code: 'IO_FAILED', message: 'disk full' } });
  });
});

describe('update', () => {
  it('requires an existing installation', async () => {
    const { ctx } = context('linux');
    expect(await update(options, ctx)).toEqual({
      ok: false,
      error: { code: 'NOT_INSTALLED', binaryPath: LINUX_BINARY },
    });
  });

  it('replaces an existing installation', async () => {
    const { fs, ctx } = context('linux');
    await install(options, ctx);
    const result = await update({ ...options, sourceBinary: '/tmp/new/host' }, ctx);
    expect(result.ok).toBe(true);
    expect(fs.files.get(LINUX_BINARY)).toBe('copy of /tmp/new/host');
  });

  it('reports a failure while checking the installation', async () => {
    const { fs, ctx } = context('linux');
    fs.exists = () => Promise.reject(new Error('EIO'));
    expect(await update(options, ctx)).toEqual({
      ok: false,
      error: { code: 'IO_FAILED', message: 'EIO' },
    });
  });
});

describe('uninstall', () => {
  it('removes the manifest and the executable on Linux', async () => {
    const { fs, ctx } = context('linux');
    await install(options, ctx);

    const result = await uninstall(['edge'], '/tmp/download/host', ctx);

    expect(result).toEqual({
      ok: true,
      value: { removed: [LINUX_MANIFEST, LINUX_BINARY], binaryLeftInPlace: null },
    });
    expect(fs.files.size).toBe(0);
  });

  it('removes the registry key on Windows', async () => {
    const { registry, ctx } = context('win32');
    await install({ ...options, sourceBinary: 'C:\\Downloads\\host.exe' }, ctx);

    const result = await uninstall(['edge'], 'C:\\Downloads\\host.exe', ctx);

    expect(result.ok && result.value.removed).toEqual([
      WINDOWS_KEY,
      WINDOWS_MANIFEST,
      WINDOWS_BINARY,
    ]);
    expect(registry.values.size).toBe(0);
  });

  it('leaves the running executable in place on Windows', async () => {
    const { fs, ctx } = context('win32');
    await install({ ...options, sourceBinary: 'C:\\Downloads\\host.exe' }, ctx);

    const result = await uninstall(['edge'], WINDOWS_BINARY, ctx);

    expect(result.ok && result.value.binaryLeftInPlace).toBe(WINDOWS_BINARY);
    expect(fs.files.has(WINDOWS_BINARY)).toBe(true);
  });

  it('succeeds when nothing is installed', async () => {
    const { ctx } = context('linux');
    expect(await uninstall(['edge'], '/x', ctx)).toEqual({
      ok: true,
      value: { removed: [], binaryLeftInPlace: null },
    });
  });
});

describe('status', () => {
  it('reports a complete installation', async () => {
    const { ctx } = context('win32');
    await install({ ...options, sourceBinary: 'C:\\Downloads\\host.exe' }, ctx);

    expect(await status(['edge'], ctx)).toEqual({
      ok: true,
      value: {
        binaryPath: WINDOWS_BINARY,
        binaryInstalled: true,
        browsers: [
          {
            browser: 'edge',
            manifestPath: WINDOWS_MANIFEST,
            registryKey: WINDOWS_KEY,
            manifestInstalled: true,
            manifestPointsToBinary: true,
            registryValue: WINDOWS_MANIFEST,
          },
        ],
      },
    });
  });

  it('reports a missing installation', async () => {
    const { ctx } = context('linux');
    const result = await status(['edge'], ctx);
    expect(result.ok && result.value).toEqual({
      binaryPath: LINUX_BINARY,
      binaryInstalled: false,
      browsers: [
        {
          browser: 'edge',
          manifestPath: LINUX_MANIFEST,
          registryKey: null,
          manifestInstalled: false,
          manifestPointsToBinary: false,
          registryValue: null,
        },
      ],
    });
  });

  it.each(['not json', '[]', '{"path": 7}', '{"path": "/other/host"}'])(
    'reports a manifest %j that does not point to the executable',
    async (text) => {
      const { fs, ctx } = context('linux');
      fs.files.set(LINUX_MANIFEST, text);
      const result = await status(['edge'], ctx);
      expect(result.ok && result.value.browsers[0]?.manifestPointsToBinary).toBe(false);
    },
  );
});
