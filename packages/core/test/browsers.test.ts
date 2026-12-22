import { describe, expect, it } from 'vitest';
import {
  BROWSERS,
  NATIVE_HOST_NAME,
  buildHostManifest,
  hostRegistration,
  installLayout,
  isBrowserId,
  isPlatform,
  isValidNativeHostName,
  joinPath,
  type UserDirectories,
} from '../src/browsers.ts';

const DEV_ID = 'abcdefghijklmnopabcdefghijklmnop';
const STORE_ID = 'ponmlkjihgfedcbaponmlkjihgfedcba';

const linuxHome: UserDirectories = { home: '/home/ada' };
const macHome: UserDirectories = { home: '/Users/ada' };
const windowsHome: UserDirectories = {
  home: 'C:\\Users\\ada',
  localAppData: 'C:\\Users\\ada\\AppData\\Local',
};

describe('platform and browser ids', () => {
  it('recognises supported values only', () => {
    expect(isPlatform('linux')).toBe(true);
    expect(isPlatform('freebsd')).toBe(false);
    expect(isBrowserId('edge')).toBe(true);
    expect(isBrowserId('toString')).toBe(false);
  });

  it('joins paths with the platform separator', () => {
    expect(joinPath('linux', '/a', 'b')).toBe('/a/b');
    expect(joinPath('win32', 'C:', 'b')).toBe('C:\\b');
  });
});

describe('native host name', () => {
  it('is a valid native messaging host name', () => {
    expect(NATIVE_HOST_NAME).toBe('dev.jazzcat.link_handoff');
    expect(isValidNativeHostName(NATIVE_HOST_NAME)).toBe(true);
  });

  it.each(['.a', 'a.', 'a..b', 'A.b', 'a-b', 'a b', ''])('rejects %j', (name) => {
    expect(isValidNativeHostName(name)).toBe(false);
  });
});

describe('installLayout', () => {
  it('uses XDG defaults on Linux', () => {
    expect(installLayout('linux', linuxHome)).toEqual({
      installDir: '/home/ada/.local/share/link-handoff',
      binaryPath: '/home/ada/.local/share/link-handoff/bin/link-handoff-host',
      logDir: '/home/ada/.local/state/link-handoff',
    });
  });

  it('honours absolute XDG directories and ignores relative ones', () => {
    const dirs = { home: '/home/ada', xdgDataHome: '/data', xdgStateHome: 'relative/state' };
    expect(installLayout('linux', dirs)).toEqual({
      installDir: '/data/link-handoff',
      binaryPath: '/data/link-handoff/bin/link-handoff-host',
      logDir: '/home/ada/.local/state/link-handoff',
    });
  });

  it('uses Application Support and Logs on macOS', () => {
    expect(installLayout('darwin', macHome)).toEqual({
      installDir: '/Users/ada/Library/Application Support/link-handoff',
      binaryPath: '/Users/ada/Library/Application Support/link-handoff/bin/link-handoff-host',
      logDir: '/Users/ada/Library/Logs/link-handoff',
    });
  });

  it('uses LOCALAPPDATA on Windows', () => {
    expect(installLayout('win32', windowsHome)).toEqual({
      installDir: 'C:\\Users\\ada\\AppData\\Local\\link-handoff',
      binaryPath: 'C:\\Users\\ada\\AppData\\Local\\link-handoff\\bin\\link-handoff-host.exe',
      logDir: 'C:\\Users\\ada\\AppData\\Local\\link-handoff\\logs',
    });
  });

  it('falls back to the profile folder when LOCALAPPDATA is missing or relative', () => {
    const expected = 'C:\\Users\\ada\\AppData\\Local\\link-handoff';
    expect(installLayout('win32', { home: 'C:\\Users\\ada' }).installDir).toBe(expected);
    expect(installLayout('win32', { home: 'C:\\Users\\ada', localAppData: 'x' }).installDir).toBe(
      expected,
    );
  });
});

describe('hostRegistration for Microsoft Edge', () => {
  it('uses the per-user manifest directory on Linux', () => {
    expect(hostRegistration(BROWSERS.edge, 'linux', linuxHome)).toEqual({
      kind: 'file',
      manifestPath:
        '/home/ada/.config/microsoft-edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json',
    });
  });

  it('honours XDG_CONFIG_HOME on Linux', () => {
    expect(
      hostRegistration(BROWSERS.edge, 'linux', { home: '/home/ada', xdgConfigHome: '/cfg' }),
    ).toEqual({
      kind: 'file',
      manifestPath: '/cfg/microsoft-edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json',
    });
  });

  it('uses Application Support on macOS', () => {
    expect(hostRegistration(BROWSERS.edge, 'darwin', macHome)).toEqual({
      kind: 'file',
      manifestPath:
        '/Users/ada/Library/Application Support/Microsoft Edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json',
    });
  });

  it('uses an HKCU registry key on Windows', () => {
    expect(hostRegistration(BROWSERS.edge, 'win32', windowsHome)).toEqual({
      kind: 'registry',
      manifestPath:
        'C:\\Users\\ada\\AppData\\Local\\link-handoff\\manifests\\edge\\dev.jazzcat.link_handoff.json',
      registryKey:
        'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\dev.jazzcat.link_handoff',
    });
  });
});

describe('buildHostManifest', () => {
  it('allows only the given extensions, without duplicates', () => {
    expect(buildHostManifest('/opt/host', [DEV_ID, STORE_ID, DEV_ID])).toEqual({
      ok: true,
      value: {
        name: 'dev.jazzcat.link_handoff',
        description: 'Link Handoff: opens links in the default browser',
        path: '/opt/host',
        type: 'stdio',
        allowed_origins: [`chrome-extension://${DEV_ID}/`, `chrome-extension://${STORE_ID}/`],
      },
    });
  });

  it('requires at least one extension id', () => {
    expect(buildHostManifest('/opt/host', [])).toEqual({
      ok: false,
      error: { code: 'NO_EXTENSION_IDS' },
    });
  });

  it.each(['*', 'abc', 'ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP', 'qbcdefghijklmnopabcdefghijklmnop'])(
    'rejects extension id %j',
    (id) => {
      expect(buildHostManifest('/opt/host', [DEV_ID, id])).toEqual({
        ok: false,
        error: { code: 'INVALID_EXTENSION_ID', id },
      });
    },
  );
});
