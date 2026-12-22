import { appendFile, mkdir, rename, stat } from 'node:fs/promises';
import type { Writable } from 'node:stream';
import type { LogFileSystem } from '../logger.ts';

export const nodeLogFileSystem: LogFileSystem = {
  async mkdir(path) {
    await mkdir(path, { recursive: true });
  },
  appendFile: (path, text) => appendFile(path, text, 'utf8'),
  async size(path) {
    try {
      return (await stat(path)).size;
    } catch (error: unknown) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  },
  rename: (from, to) => rename(from, to),
};

/** Writes a buffer and waits until it has been flushed to the stream. */
export function writeAll(stream: Writable, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.write(data, (error) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    });
  });
}
