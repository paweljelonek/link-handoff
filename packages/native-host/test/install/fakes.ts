import type { InstallFileSystem, Registry } from '../../src/install/installer.ts';

export class MemoryInstallFileSystem implements InstallFileSystem {
  readonly files = new Map<string, string>();
  readonly executables = new Set<string>();
  readonly dirs = new Set<string>();
  failOn: string | null = null;

  #check(path: string): void {
    if (this.failOn !== null && path.includes(this.failOn)) {
      throw new Error(`EACCES: ${path}`);
    }
  }

  mkdir(path: string): Promise<void> {
    this.dirs.add(path);
    return Promise.resolve();
  }

  readText(path: string): Promise<string | null> {
    return Promise.resolve(this.files.get(path) ?? null);
  }

  writeText(path: string, text: string): Promise<void> {
    this.#check(path);
    this.files.set(path, text);
    return Promise.resolve();
  }

  copyExecutable(from: string, to: string): Promise<void> {
    this.#check(to);
    this.files.set(to, `copy of ${from}`);
    this.executables.add(to);
    return Promise.resolve();
  }

  exists(path: string): Promise<boolean> {
    return Promise.resolve(this.files.has(path));
  }

  remove(path: string): Promise<boolean> {
    this.executables.delete(path);
    return Promise.resolve(this.files.delete(path));
  }
}

export class MemoryRegistry implements Registry {
  readonly values = new Map<string, string>();

  setDefault(key: string, value: string): Promise<void> {
    this.values.set(key, value);
    return Promise.resolve();
  }

  getDefault(key: string): Promise<string | null> {
    return Promise.resolve(this.values.get(key) ?? null);
  }

  deleteKey(key: string): Promise<boolean> {
    return Promise.resolve(this.values.delete(key));
  }
}
