import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RegExeRegistry,
  nodeExec,
  nodeInstallFileSystem,
  unavailableRegistry,
  type ExecFn,
  type ExecResult,
} from '../../src/install/nodeInstallAdapters.ts';

let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'link-handoff-install-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('nodeInstallFileSystem', () => {
  it('writes, reads, copies, checks and removes files', async () => {
    const fs = nodeInstallFileSystem;
    const nested = join(dir, 'a', 'b');
    const source = join(dir, 'source');
    const target = join(nested, 'host');
    writeFileSync(source, 'binary');

    await fs.mkdir(nested);
    await fs.writeText(join(nested, 'm.json'), '{}');
    expect(await fs.readText(join(nested, 'm.json'))).toBe('{}');
    expect(await fs.readText(join(nested, 'missing'))).toBeNull();
    await fs.copyExecutable(source, target);
    expect(readFileSync(target, 'utf8')).toBe('binary');
    if (process.platform !== 'win32') {
      expect(statSync(target).mode & 0o777).toBe(0o755);
    }
    expect(await fs.exists(target)).toBe(true);
    expect(await fs.remove(target)).toBe(true);
    expect(await fs.exists(target)).toBe(false);
    expect(await fs.remove(target)).toBe(false);
  });

  it('rethrows errors other than a missing file', async () => {
    const bad = join(dir, '\u0000');
    await expect(nodeInstallFileSystem.readText(bad)).rejects.toThrow();
    await expect(nodeInstallFileSystem.exists(bad)).rejects.toThrow();
    await expect(nodeInstallFileSystem.remove(bad)).rejects.toThrow();
  });
});

describe('nodeExec', () => {
  it('returns the exit code and output without throwing', async () => {
    const script = 'process.stdout.write("out"); process.stderr.write("err"); process.exit(3)';
    expect(await nodeExec(process.execPath, ['-e', script])).toEqual({
      exitCode: 3,
      stdout: 'out',
      stderr: 'err',
    });
    expect((await nodeExec(process.execPath, ['-e', ''])).exitCode).toBe(0);
  });

  it('rejects when the program cannot be started', async () => {
    await expect(nodeExec(join(dir, 'missing-program'), [])).rejects.toThrow();
  });
});

function fakeExec(results: ExecResult[]) {
  const calls: { file: string; args: readonly string[] }[] = [];
  const exec: ExecFn = (file, args) => {
    calls.push({ file, args });
    return Promise.resolve(results.shift() ?? { exitCode: 0, stdout: '', stderr: '' });
  };
  return { exec, calls };
}

const KEY = 'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\dev.jazzcat.link_handoff';
const QUERY_OUTPUT = `\r\n${KEY}\r\n    (Default)    REG_SZ    C:\\Users\\ada\\x y\\m.json\r\n\r\n`;

describe('RegExeRegistry', () => {
  it('sets the default value with reg add', async () => {
    const { exec, calls } = fakeExec([{ exitCode: 0, stdout: '', stderr: '' }]);
    await new RegExeRegistry(exec, 'C:\\Windows').setDefault(KEY, 'C:\\m.json');
    expect(calls).toEqual([
      {
        file: 'C:\\Windows\\System32\\reg.exe',
        args: ['add', KEY, '/ve', '/t', 'REG_SZ', '/d', 'C:\\m.json', '/f'],
      },
    ]);
  });

  it('reports a failed reg add', async () => {
    const { exec } = fakeExec([
      { exitCode: 1, stdout: '', stderr: 'ERROR: Access is denied.\r\n' },
    ]);
    await expect(new RegExeRegistry(exec, undefined).setDefault(KEY, 'x')).rejects.toThrow(
      `reg add ${KEY} failed: ERROR: Access is denied.`,
    );
  });

  it('reads the default value, also with spaces and a localised label', async () => {
    const { exec } = fakeExec([
      { exitCode: 0, stdout: QUERY_OUTPUT, stderr: '' },
      { exitCode: 0, stdout: QUERY_OUTPUT.replace('(Default)', '(Domyślna)'), stderr: '' },
    ]);
    const registry = new RegExeRegistry(exec, 'D:\\Win');
    expect(await registry.getDefault(KEY)).toBe('C:\\Users\\ada\\x y\\m.json');
    expect(await registry.getDefault(KEY)).toBe('C:\\Users\\ada\\x y\\m.json');
  });

  it('reads a missing key or value as null', async () => {
    const { exec } = fakeExec([
      {
        exitCode: 1,
        stdout: '',
        stderr: 'ERROR: The system was unable to find the specified registry key or value.',
      },
      { exitCode: 0, stdout: `\r\n${KEY}\r\n`, stderr: '' },
    ]);
    const registry = new RegExeRegistry(exec, 'relative');
    expect(await registry.getDefault(KEY)).toBeNull();
    expect(await registry.getDefault(KEY)).toBeNull();
  });

  it('deletes an existing key', async () => {
    const { exec, calls } = fakeExec([
      { exitCode: 0, stdout: QUERY_OUTPUT, stderr: '' },
      { exitCode: 0, stdout: '', stderr: '' },
    ]);
    expect(await new RegExeRegistry(exec, undefined).deleteKey(KEY)).toBe(true);
    expect(calls[1]?.args).toEqual(['delete', KEY, '/f']);
  });

  it('reports a missing key without deleting', async () => {
    const { exec, calls } = fakeExec([{ exitCode: 1, stdout: '', stderr: '' }]);
    expect(await new RegExeRegistry(exec, undefined).deleteKey(KEY)).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('reports a failed delete', async () => {
    const { exec } = fakeExec([
      { exitCode: 0, stdout: QUERY_OUTPUT, stderr: '' },
      { exitCode: 1, stdout: '', stderr: 'denied' },
    ]);
    await expect(new RegExeRegistry(exec, undefined).deleteKey(KEY)).rejects.toThrow(
      `reg delete ${KEY} failed: denied`,
    );
  });
});

describe('unavailableRegistry', () => {
  it('reads nothing and refuses writes', async () => {
    expect(await unavailableRegistry.getDefault(KEY)).toBeNull();
    expect(await unavailableRegistry.deleteKey(KEY)).toBe(false);
    await expect(unavailableRegistry.setDefault(KEY, 'x')).rejects.toThrow('only on Windows');
  });
});
