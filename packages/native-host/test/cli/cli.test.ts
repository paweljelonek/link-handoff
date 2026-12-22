import { describe, expect, it } from 'vitest';
import {
  EXIT_FAILURE,
  EXIT_OK,
  EXIT_USAGE,
  runCli,
  type CliDependencies,
} from '../../src/cli/cli.ts';
import { MemoryInstallFileSystem, MemoryRegistry } from '../install/fakes.ts';

const DEV_ID = 'ijllemnldlcjjdehfbgepcheidlfendp';
const BINARY = '/home/ada/.local/share/link-handoff/bin/link-handoff-host';

function setup(changes: Partial<CliDependencies> = {}) {
  const output: string[] = [];
  const errors: string[] = [];
  const fs = new MemoryInstallFileSystem();
  const deps: CliDependencies = {
    platform: 'linux',
    dirs: { home: '/home/ada' },
    fs,
    registry: new MemoryRegistry(),
    version: '1.2.3',
    executablePath: '/tmp/download/link-handoff-host-linux-x64',
    isSingleExecutable: true,
    defaultExtensionIds: [DEV_ID],
    out: (text) => output.push(text),
    err: (text) => errors.push(text),
    ...changes,
  };
  return { deps, fs, output, errors, run: (...args: string[]) => runCli(args, deps) };
}

describe('runCli', () => {
  it('prints the version', async () => {
    const { run, output } = setup();
    expect(await run('--version')).toBe(EXIT_OK);
    expect(output).toEqual(['1.2.3\n']);
  });

  it('prints help', async () => {
    const { run, output } = setup();
    expect(await run('--help')).toBe(EXIT_OK);
    expect(output.join('')).toContain('Usage: link-handoff-host <command>');
  });

  it('prints help and fails without a command', async () => {
    const { run, output } = setup();
    expect(await run()).toBe(EXIT_USAGE);
    expect(output.join('')).toContain('Commands:');
  });

  it.each([['frobnicate'], ['install', 'extra'], ['--unknown']])('rejects %j', async (...args) => {
    const { run, errors } = setup();
    expect(await run(...args)).toBe(EXIT_USAGE);
    expect(errors.join('')).toContain('Usage:');
  });

  it('rejects unsupported browsers', async () => {
    const { run, errors } = setup();
    expect(await run('install', '--browser', 'netscape')).toBe(EXIT_USAGE);
    expect(errors).toEqual(['Unsupported browser: netscape\n']);
  });

  it('installs with the built-in extension ids', async () => {
    const { run, fs, output } = setup();
    expect(await run('install')).toBe(EXIT_OK);
    expect(fs.files.get(BINARY)).toBe('copy of /tmp/download/link-handoff-host-linux-x64');
    expect(output.join('')).toBe(
      `Link Handoff native host installed: ${BINARY}\n` +
        '  Microsoft Edge: /home/ada/.config/microsoft-edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json\n' +
        'Restart the browser if it was running.\n',
    );
  });

  it('installs with extension ids from the command line', async () => {
    const { run, fs } = setup();
    const storeId = 'ponmlkjihgfedcbaponmlkjihgfedcba';
    await run('install', '--extension-id', storeId, '--browser', 'edge');
    const manifest = [...fs.files.entries()].find(([path]) => path.endsWith('.json'))?.[1] ?? '';
    expect(JSON.parse(manifest)).toEqual(
      expect.objectContaining({ allowed_origins: [`chrome-extension://${storeId}/`] }),
    );
  });

  it('refuses to install from the JavaScript bundle', async () => {
    const { run, errors } = setup({ isSingleExecutable: false });
    expect(await run('install')).toBe(EXIT_USAGE);
    expect(errors).toEqual(['Run "install" from the built link-handoff-host executable.\n']);
  });

  it.each([
    [['bad-id'], 'Cannot build the host manifest: invalid extension id: bad-id\n'],
    [[], 'Cannot build the host manifest: no extension id given\n'],
  ])('reports invalid extension ids %j', async (ids, message) => {
    const { run, errors } = setup({ defaultExtensionIds: ids });
    expect(await run('install')).toBe(EXIT_FAILURE);
    expect(errors).toEqual([message]);
  });

  it('reports an update without an installation', async () => {
    const { run, errors } = setup();
    expect(await run('update')).toBe(EXIT_FAILURE);
    expect(errors).toEqual([
      `Link Handoff is not installed (${BINARY} not found). Use "install".\n`,
    ]);
  });

  it('updates an installation', async () => {
    const { run, output } = setup();
    await run('install');
    expect(await run('update')).toBe(EXIT_OK);
    expect(output.at(-1)).toContain('native host updated');
  });

  it('reports I/O failures', async () => {
    const { run, fs, errors } = setup();
    fs.failOn = 'link-handoff-host';
    expect(await run('install')).toBe(EXIT_FAILURE);
    expect(errors).toEqual([`Installation failed: EACCES: ${BINARY}\n`]);
  });

  it('shows the status of an installation', async () => {
    const { run, output } = setup();
    expect(await run('status')).toBe(EXIT_FAILURE);
    await run('install');
    expect(await run('status')).toBe(EXIT_OK);
    expect(output.at(-1)).toBe(
      `Executable: ${BINARY} (installed)\n` +
        'Microsoft Edge: registered (/home/ada/.config/microsoft-edge/NativeMessagingHosts/dev.jazzcat.link_handoff.json)\n',
    );
  });

  it('shows a manifest that points elsewhere and the registry value on Windows', async () => {
    const { run, fs, output } = setup({
      platform: 'win32',
      dirs: { home: 'C:\\Users\\ada' },
      executablePath: 'C:\\Downloads\\host.exe',
    });
    await run('install');
    const manifest = [...fs.files.keys()].find((path) => path.endsWith('.json')) ?? '';
    fs.files.set(manifest, '{"path":"C:\\\\elsewhere.exe"}');

    expect(await run('status')).toBe(EXIT_FAILURE);
    expect(output.at(-1)).toContain('registered for another executable');
    expect(output.at(-1)).toContain(
      'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\dev.jazzcat.link_handoff = C:\\Users',
    );
  });

  it('shows a missing registry value', async () => {
    const { run, output } = setup({ platform: 'win32', dirs: { home: 'C:\\Users\\ada' } });
    await run('status');
    expect(output.at(-1)).toContain('= (missing)');
  });

  it('reports status failures', async () => {
    const { run, fs, errors } = setup();
    fs.readText = () => Promise.reject(new Error('EIO'));
    expect(await run('status')).toBe(EXIT_FAILURE);
    expect(errors).toEqual(['Installation failed: EIO\n']);
  });

  it('uninstalls', async () => {
    const { run, output } = setup();
    await run('install');
    expect(await run('uninstall')).toBe(EXIT_OK);
    expect(output.at(-1)).toContain('native host uninstalled.\n  removed ');
  });

  it('explains when Windows keeps the running executable', async () => {
    const binary = 'C:\\Users\\ada\\AppData\\Local\\link-handoff\\bin\\link-handoff-host.exe';
    const { run, output } = setup({
      platform: 'win32',
      dirs: { home: 'C:\\Users\\ada' },
      executablePath: binary,
    });
    await run('install');
    await run('uninstall');
    expect(output.at(-1)).toContain(`${binary} is running; delete it after this command ends.`);
  });

  it('reports uninstall failures', async () => {
    const { run, fs, errors } = setup();
    fs.remove = () => Promise.reject(new Error('EBUSY'));
    expect(await run('uninstall')).toBe(EXIT_FAILURE);
    expect(errors).toEqual(['Installation failed: EBUSY\n']);
  });
});
