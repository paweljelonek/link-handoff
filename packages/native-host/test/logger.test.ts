import { describe, expect, it } from 'vitest';
import { FileLogger, MAX_LOG_BYTES, type LogFileSystem } from '../src/logger.ts';

class MemoryFileSystem implements LogFileSystem {
  readonly files = new Map<string, string>();
  readonly dirs: string[] = [];
  failure: Error | string | null = null;

  mkdir(path: string): Promise<void> {
    if (this.failure !== null) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- testing both kinds
      return Promise.reject(this.failure);
    }
    this.dirs.push(path);
    return Promise.resolve();
  }

  appendFile(path: string, text: string): Promise<void> {
    this.files.set(path, (this.files.get(path) ?? '') + text);
    return Promise.resolve();
  }

  size(path: string): Promise<number | null> {
    const content = this.files.get(path);
    return Promise.resolve(content === undefined ? null : Buffer.byteLength(content));
  }

  rename(from: string, to: string): Promise<void> {
    this.files.set(to, this.files.get(from) ?? '');
    this.files.delete(from);
    return Promise.resolve();
  }
}

const NOW = new Date('2026-12-22T10:00:00.000Z');

function setup() {
  const fs = new MemoryFileSystem();
  const failures: string[] = [];
  const logger = new FileLogger(
    fs,
    'linux',
    '/state/link-handoff',
    () => NOW,
    (message) => {
      failures.push(message);
    },
  );
  return { fs, failures, logger };
}

describe('FileLogger', () => {
  it('appends one line per event', async () => {
    const { fs, logger } = setup();

    await logger.info('ping');
    await logger.error('open failed', { reason: 'x' });

    expect(fs.dirs).toEqual(['/state/link-handoff', '/state/link-handoff']);
    expect(fs.files.get('/state/link-handoff/host.log')).toBe(
      '2026-12-22T10:00:00.000Z INFO ping {}\n' +
        '2026-12-22T10:00:00.000Z ERROR open failed {"reason":"x"}\n',
    );
  });

  it('rotates the log when it reaches the size limit', async () => {
    const { fs, logger } = setup();
    fs.files.set('/state/link-handoff/host.log', 'x'.repeat(MAX_LOG_BYTES));

    await logger.info('next');

    expect(fs.files.get('/state/link-handoff/host.log.1')?.length).toBe(MAX_LOG_BYTES);
    expect(fs.files.get('/state/link-handoff/host.log')).toContain('INFO next');
  });

  it('reports write failures instead of throwing', async () => {
    const { fs, failures, logger } = setup();
    fs.failure = new Error('EACCES');
    await logger.info('ping');
    fs.failure = 'EROFS';
    await logger.info('ping');

    expect(failures).toEqual([
      'Link Handoff: cannot write log /state/link-handoff/host.log: EACCES\n',
      'Link Handoff: cannot write log /state/link-handoff/host.log: EROFS\n',
    ]);
  });

  it('uses the Windows separator on Windows', async () => {
    const fs = new MemoryFileSystem();
    const logger = new FileLogger(
      fs,
      'win32',
      'C:\\logs',
      () => NOW,
      () => undefined,
    );
    await logger.info('ping');
    expect([...fs.files.keys()]).toEqual(['C:\\logs\\host.log']);
  });
});
