import { describe, expect, it } from 'vitest';
import { FRAME_HEADER_BYTES, FrameDecoder, encodeFrame, readFirstMessage } from '../src/codec.ts';

function frame(message: unknown): Buffer {
  const encoded = encodeFrame(message, Number.MAX_SAFE_INTEGER);
  if (!encoded.ok) {
    throw new Error('encoding failed');
  }
  return encoded.value;
}

function rawFrame(body: string | Buffer, declaredLength?: number): Buffer {
  const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  const header = Buffer.alloc(FRAME_HEADER_BYTES);
  header.writeUInt32LE(declaredLength ?? bytes.length);
  return Buffer.concat([header, bytes]);
}

async function* chunks(...parts: Buffer[]): AsyncGenerator<Buffer> {
  for (const part of parts) {
    yield await Promise.resolve(part);
  }
}

function split(buffer: Buffer, size: number): Buffer[] {
  const parts: Buffer[] = [];
  for (let offset = 0; offset < buffer.length; offset += size) {
    parts.push(buffer.subarray(offset, offset + size));
  }
  return parts;
}

describe('encodeFrame', () => {
  it('writes a little-endian length followed by UTF-8 JSON', () => {
    const encoded = encodeFrame({ a: 'ż' }, 100);
    expect(encoded.ok && [...encoded.value]).toEqual([
      ...[10, 0, 0, 0],
      ...Buffer.from('{"a":"ż"}', 'utf8'),
    ]);
  });

  it('refuses messages over the limit', () => {
    expect(encodeFrame('x'.repeat(10), 5)).toEqual({
      ok: false,
      error: { code: 'MESSAGE_TOO_LARGE', message: 'Message of 12 bytes exceeds 5 bytes' },
    });
  });

  it('accepts a message of exactly the limit', () => {
    expect(encodeFrame('xxx', 5).ok).toBe(true);
  });
});

describe('FrameDecoder', () => {
  it('decodes a frame delivered at once', () => {
    expect(new FrameDecoder(100).push(frame({ type: 'ping' }))).toEqual({
      kind: 'message',
      value: { type: 'ping' },
    });
  });

  it('decodes a frame delivered one byte at a time', () => {
    const decoder = new FrameDecoder(100);
    const bytes = frame({ type: 'ping', text: 'zażółć' });
    const steps = split(bytes, 1).map((part) => decoder.push(part));

    expect(steps.slice(0, -1).every((step) => step.kind === 'need-more')).toBe(true);
    expect(steps.at(-1)).toEqual({ kind: 'message', value: { type: 'ping', text: 'zażółć' } });
  });

  it('decodes several frames delivered in one chunk', () => {
    const decoder = new FrameDecoder(100);
    expect(decoder.push(Buffer.concat([frame(1), frame(2)]))).toEqual({
      kind: 'message',
      value: 1,
    });
    expect(decoder.next()).toEqual({ kind: 'message', value: 2 });
    expect(decoder.next()).toEqual({ kind: 'need-more' });
    expect(decoder.bufferedBytes).toBe(0);
  });

  it('rejects an oversized frame from its header alone', () => {
    const decoder = new FrameDecoder(10);
    const header = rawFrame(Buffer.alloc(0), 11);
    expect(decoder.push(header)).toEqual({
      kind: 'error',
      error: { code: 'MESSAGE_TOO_LARGE', message: 'Frame of 11 bytes exceeds 10 bytes' },
    });
  });

  it('rejects a frame of the largest possible length without buffering it', () => {
    const decoder = new FrameDecoder(65_536);
    expect(decoder.push(Buffer.from([0xff, 0xff, 0xff, 0xff])).kind).toBe('error');
  });

  it('rejects invalid JSON', () => {
    expect(new FrameDecoder(100).push(rawFrame('{nope'))).toEqual({
      kind: 'error',
      error: { code: 'BAD_JSON', message: 'Message is not valid JSON' },
    });
  });
});

describe('readFirstMessage', () => {
  it('returns the first message without waiting for the end of input', async () => {
    async function* neverEnding(): AsyncGenerator<Buffer> {
      yield await Promise.resolve(frame({ id: 1 }));
      await new Promise(() => undefined);
    }
    expect(await readFirstMessage(neverEnding(), 100)).toEqual({ ok: true, value: { id: 1 } });
  });

  it('reassembles a message split over chunks', async () => {
    const parts = split(frame({ id: 'split' }), 3);
    expect(await readFirstMessage(chunks(...parts), 100)).toEqual({
      ok: true,
      value: { id: 'split' },
    });
  });

  it('reports an oversized message', async () => {
    const result = await readFirstMessage(chunks(rawFrame('x'.repeat(20))), 10);
    expect(result.ok ? null : result.error.code).toBe('MESSAGE_TOO_LARGE');
  });

  it('reports invalid JSON', async () => {
    const result = await readFirstMessage(chunks(rawFrame('nope')), 10);
    expect(result.ok ? null : result.error.code).toBe('BAD_JSON');
  });

  it('reports empty input', async () => {
    expect(await readFirstMessage(chunks(), 10)).toEqual({
      ok: false,
      error: { code: 'BAD_FRAME', message: 'Input ended before a message arrived' },
    });
  });

  it('reports input that ends inside a frame', async () => {
    const truncated = frame({ id: 1 }).subarray(0, 6);
    expect(await readFirstMessage(chunks(truncated), 100)).toEqual({
      ok: false,
      error: { code: 'BAD_FRAME', message: 'Input ended in the middle of a message' },
    });
  });
});
