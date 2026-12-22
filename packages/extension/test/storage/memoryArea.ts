import type { KeyValueArea } from '../../src/storage/keyValueArea.ts';

/** In-memory storage area that copies values like the browser does. */
export class MemoryArea implements KeyValueArea {
  items: Record<string, unknown> = {};
  failWith: Error | null = null;
  writes = 0;

  getAll(): Promise<Readonly<Record<string, unknown>>> {
    return Promise.resolve(structuredClone(this.items));
  }

  set(items: Readonly<Record<string, unknown>>): Promise<void> {
    if (this.failWith !== null) {
      return Promise.reject(this.failWith);
    }
    this.writes += 1;
    Object.assign(this.items, structuredClone(items));
    return Promise.resolve();
  }

  remove(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- removing stored keys by name
      delete this.items[key];
    }
    return Promise.resolve();
  }
}
