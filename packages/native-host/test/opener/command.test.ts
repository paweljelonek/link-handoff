import { describe, expect, it } from 'vitest';
import { childEnvironment, openCommand } from '../../src/opener/command.ts';

const URL_TEXT = 'https://example.com/?a=1&b=2|x^y%20';

describe('openCommand', () => {
  it('uses xdg-open on Linux', () => {
    expect(openCommand('linux', URL_TEXT, {})).toEqual({ command: 'xdg-open', args: [URL_TEXT] });
  });

  it('uses the absolute path of open on macOS', () => {
    expect(openCommand('darwin', URL_TEXT, {})).toEqual({
      command: '/usr/bin/open',
      args: [URL_TEXT],
    });
  });

  it('uses rundll32 FileProtocolHandler on Windows, never cmd', () => {
    const command = openCommand('win32', URL_TEXT, { SystemRoot: 'D:\\Win' });
    expect(command).toEqual({
      command: 'D:\\Win\\System32\\rundll32.exe',
      args: ['url.dll,FileProtocolHandler', URL_TEXT],
    });
    expect(command.command.toLowerCase()).not.toContain('cmd');
  });

  it.each([undefined, '', 'relative\\path', '\\\\server\\share'])(
    'falls back to C:\\Windows for SystemRoot %j',
    (root) => {
      expect(openCommand('win32', URL_TEXT, { SystemRoot: root }).command).toBe(
        'C:\\Windows\\System32\\rundll32.exe',
      );
    },
  );

  it('passes the URL as exactly one argument', () => {
    for (const platform of ['linux', 'darwin', 'win32'] as const) {
      expect(openCommand(platform, URL_TEXT, {}).args.at(-1)).toBe(URL_TEXT);
    }
  });
});

describe('childEnvironment', () => {
  it('drops browser launcher variables and undefined values', () => {
    expect(
      childEnvironment({
        PATH: '/usr/bin',
        CHROME_DESKTOP: 'microsoft-edge.desktop',
        CHROME_WRAPPER: '/opt/microsoft/msedge/microsoft-edge',
        EMPTY: undefined,
      }),
    ).toEqual({ PATH: '/usr/bin' });
  });
});
