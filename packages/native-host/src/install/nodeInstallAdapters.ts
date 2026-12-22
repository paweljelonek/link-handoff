import { execFile } from 'node:child_process';
import { chmod, copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import type { InstallFileSystem, Registry } from './installer.ts';

const EXECUTABLE_MODE = 0o755;

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export const nodeInstallFileSystem: InstallFileSystem = {
  async mkdir(path) {
    await mkdir(path, { recursive: true });
  },
  async readText(path) {
    try {
      return await readFile(path, 'utf8');
    } catch (error: unknown) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  },
  writeText: (path, text) => writeFile(path, text, 'utf8'),
  async copyExecutable(from, to) {
    await copyFile(from, to);
    await chmod(to, EXECUTABLE_MODE);
  },
  async exists(path) {
    try {
      await stat(path);
      return true;
    } catch (error: unknown) {
      if (isMissing(error)) {
        return false;
      }
      throw error;
    }
  },
  async remove(path) {
    try {
      await stat(path);
    } catch (error: unknown) {
      if (isMissing(error)) {
        return false;
      }
      throw error;
    }
    await rm(path);
    return true;
  },
};

export interface ExecResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs a program without a shell and reports its exit code instead of throwing on failure. */
export type ExecFn = (file: string, args: readonly string[]) => Promise<ExecResult>;

export const nodeExec: ExecFn = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, [...args], { shell: false, windowsHide: true }, (error, stdout, stderr) => {
      if (error === null) {
        resolve({ exitCode: 0, stdout, stderr });
      } else if (typeof error.code === 'number') {
        resolve({ exitCode: error.code, stdout, stderr });
      } else {
        // The program could not be started at all (for example ENOENT).
        reject(new Error(`Cannot run ${file}: ${error.message}`, { cause: error }));
      }
    });
  });

const DEFAULT_WINDOWS_ROOT = 'C:\\Windows';
const WINDOWS_ABSOLUTE_PATH = /^[A-Za-z]:\\/;
const EXIT_SUCCESS = 0;
/** Line of `reg query /ve` output holding the default value, e.g. `(Default)    REG_SZ    C:\x.json`. */
const DEFAULT_VALUE_LINE = /\sREG_SZ\s+(?<value>.+?)\s*$/m;

/** Edits HKEY_CURRENT_USER through reg.exe, with arguments passed without a shell. */
export class RegExeRegistry implements Registry {
  readonly #exec: ExecFn;
  readonly #regExe: string;

  constructor(exec: ExecFn, systemRoot: string | undefined) {
    this.#exec = exec;
    const root =
      systemRoot !== undefined && WINDOWS_ABSOLUTE_PATH.test(systemRoot)
        ? systemRoot
        : DEFAULT_WINDOWS_ROOT;
    this.#regExe = `${root}\\System32\\reg.exe`;
  }

  async setDefault(key: string, value: string): Promise<void> {
    const result = await this.#exec(this.#regExe, [
      'add',
      key,
      '/ve',
      '/t',
      'REG_SZ',
      '/d',
      value,
      '/f',
    ]);
    if (result.exitCode !== EXIT_SUCCESS) {
      throw new Error(`reg add ${key} failed: ${result.stderr.trim()}`);
    }
  }

  async getDefault(key: string): Promise<string | null> {
    const result = await this.#exec(this.#regExe, ['query', key, '/ve']);
    if (result.exitCode !== EXIT_SUCCESS) {
      return null;
    }
    return DEFAULT_VALUE_LINE.exec(result.stdout)?.groups?.['value'] ?? null;
  }

  async deleteKey(key: string): Promise<boolean> {
    if ((await this.getDefault(key)) === null) {
      return false;
    }
    const result = await this.#exec(this.#regExe, ['delete', key, '/f']);
    if (result.exitCode !== EXIT_SUCCESS) {
      throw new Error(`reg delete ${key} failed: ${result.stderr.trim()}`);
    }
    return true;
  }
}

/** Registry stand-in for platforms without one; the installer never calls it there. */
export const unavailableRegistry: Registry = {
  setDefault: () => Promise.reject(new Error('The registry exists only on Windows')),
  getDefault: () => Promise.resolve(null),
  deleteKey: () => Promise.resolve(false),
};
