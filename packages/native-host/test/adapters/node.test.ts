import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nodeLogFileSystem, writeAll } from '../../src/adapters/node.ts';
import { RecordingOpener } from '../../src/opener/recordingOpener.ts';

let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'link-handoff-fs-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('nodeLogFileSystem', () => {
  it('creates directories, appends, measures and renames files', async () => {
    const logDir = join(dir, 'a', 'b');
    const file = join(logDir, 'host.log');

    await nodeLogFileSystem.mkdir(logDir);
    expect(await nodeLogFileSystem.size(file)).toBeNull();
    await nodeLogFileSystem.appendFile(file, 'zażółć\n');
    expect(await nodeLogFileSystem.size(file)).toBe(Buffer.byteLength('zażółć\n'));
    await nodeLogFileSystem.rename(file, `${file}.1`);

    expect(readFileSync(`${file}.1`, 'utf8')).toBe('zażółć\n');
  });

  it('rethrows errors other than a missing file', async () => {
    await expect(nodeLogFileSystem.size(join(dir, '\u0000'))).rejects.toThrow();
  });
});

describe('writeAll', () => {
  it('resolves once the data is written', async () => {
    const stream = new PassThrough();
    await writeAll(stream, Buffer.from('abc'));
    expect(stream.read()).toEqual(Buffer.from('abc'));
  });

  it('rejects when the stream fails', async () => {
    const broken = new Writable({
      write(_chunk, _encoding, callback) {
        callback(new Error('EPIPE'));
      },
    });
    broken.on('error', () => undefined);
    await expect(writeAll(broken, Buffer.from('abc'))).rejects.toThrow('EPIPE');
  });
});

describe('RecordingOpener', () => {
  it('appends each URL to the record file', async () => {
    const file = join(dir, 'opened.txt');
    const opener = new RecordingOpener(file);

    expect(await opener.open('https://a.example/')).toEqual({ ok: true, value: undefined });
    await opener.open('https://b.example/');

    expect(readFileSync(file, 'utf8')).toBe('https://a.example/\nhttps://b.example/\n');
  });
});
