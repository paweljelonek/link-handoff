import { describe, expect, it } from 'vitest';
import { FRAME_HEADER_BYTES, encodeFrame } from '../src/codec.ts';
import type { HandlerDependencies } from '../src/handler.ts';
import { runHost } from '../src/runHost.ts';
import { FakeOpener, MemoryLogger } from './fakes.ts';

const hostInfo = { version: '1.2.3', platform: 'linux', protocol: { min: 1, max: 1 } };

function frame(message: unknown): Buffer {
  const encoded = encodeFrame(message, Number.MAX_SAFE_INTEGER);
  if (!encoded.ok) {
    throw new Error('encoding failed');
  }
  return encoded.value;
}

async function* input(...chunks: Buffer[]): AsyncGenerator<Buffer> {
  for (const chunk of chunks) {
    yield await Promise.resolve(chunk);
  }
}

async function exchange(chunks: Buffer[], deps: Partial<HandlerDependencies> = {}) {
  const written: Buffer[] = [];
  const logger = new MemoryLogger();
  const response = await runHost(
    {
      input: input(...chunks),
      write: (data) => {
        written.push(data);
        return Promise.resolve();
      },
    },
    { opener: new FakeOpener(), logger, hostInfo, ...deps },
  );
  const [only] = written;
  const decoded: unknown =
    only === undefined ? undefined : JSON.parse(only.subarray(FRAME_HEADER_BYTES).toString('utf8'));
  return { response, written, decoded, logger };
}

describe('runHost', () => {
  it('answers the first request with exactly one frame', async () => {
    const { written, decoded } = await exchange([
      frame({ v: 1, id: 'a', type: 'ping' }),
      frame({ v: 1, id: 'b', type: 'ping' }),
    ]);
    expect(written).toHaveLength(1);
    expect(decoded).toEqual({ v: 1, id: 'a', ok: true, type: 'pong', host: hostInfo });
  });

  it('answers unreadable input with an error frame', async () => {
    const { decoded, logger } = await exchange([Buffer.from([1, 0])]);
    expect(decoded).toEqual({
      v: 1,
      id: null,
      ok: false,
      error: { code: 'BAD_FRAME', message: 'Input ended in the middle of a message' },
    });
    expect(logger.lines).toEqual(['INFO request rejected {"code":"BAD_FRAME"}']);
  });

  it('answers an oversized request without reading it', async () => {
    const header = Buffer.alloc(FRAME_HEADER_BYTES);
    header.writeUInt32LE(10_000_000);
    const { decoded } = await exchange([header]);
    expect(decoded).toEqual(
      expect.objectContaining({
        ok: false,
        error: expect.objectContaining({ code: 'MESSAGE_TOO_LARGE' }) as unknown,
      }),
    );
  });

  it('turns unexpected exceptions into an INTERNAL error', async () => {
    const opener = {
      open: () => Promise.reject(new Error('disk on fire')),
    };
    const { decoded, logger } = await exchange(
      [frame({ v: 1, id: 'a', type: 'open', url: 'https://example.com/' })],
      { opener },
    );
    expect(decoded).toEqual({
      v: 1,
      id: null,
      ok: false,
      error: { code: 'INTERNAL', message: 'Unexpected host error' },
    });
    expect(logger.lines).toEqual(['ERROR internal error {"reason":"disk on fire"}']);
  });

  it('reports exceptions that are not errors', async () => {
    const opener = {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- testing defensive handling
      open: () => Promise.reject('odd'),
    };
    const { logger } = await exchange(
      [frame({ v: 1, id: 'a', type: 'open', url: 'https://example.com/' })],
      { opener },
    );
    expect(logger.lines).toEqual(['ERROR internal error {"reason":"odd"}']);
  });

  it('replaces a response over the browser limit with an INTERNAL error', async () => {
    const huge = { ...hostInfo, version: 'x'.repeat(2 * 1024 * 1024) };
    const { decoded, response, logger } = await exchange([frame({ v: 1, id: 'a', type: 'ping' })], {
      hostInfo: huge,
    });
    expect(response).toEqual(decoded);
    expect(decoded).toEqual({
      v: 1,
      id: null,
      ok: false,
      error: { code: 'INTERNAL', message: 'Response could not be encoded' },
    });
    expect(logger.lines.at(-1)).toBe('ERROR response too large {"code":"MESSAGE_TOO_LARGE"}');
  });
});
