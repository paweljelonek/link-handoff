import { describe, expect, it } from 'vitest';
import {
  HOST_RESPONSE_TIMEOUT_MS,
  NativeHostClient,
  type NativeSend,
} from '../../src/background/nativeHostClient.ts';
import { FakeScheduler } from './fakes.ts';

const ID = 'request-1';
const host = { version: '0.1.0', platform: 'linux', protocol: { min: 1, max: 1 } };

function client(send: NativeSend, scheduler = new FakeScheduler()) {
  return new NativeHostClient(send, () => ID, scheduler.schedule);
}

describe('NativeHostClient', () => {
  it('sends an open request and accepts the confirmation', async () => {
    const sent: unknown[] = [];
    const result = await client((message) => {
      sent.push(message);
      return Promise.resolve({ v: 1, id: ID, ok: true, type: 'opened' });
    }).open('https://example.com/', true);

    expect(result).toEqual({ ok: true, value: undefined });
    expect(sent).toEqual([
      { v: 1, id: ID, type: 'open', url: 'https://example.com/', debug: true },
    ]);
  });

  it('pings the host and returns its details', async () => {
    const result = await client(() =>
      Promise.resolve({ v: 1, id: ID, ok: true, type: 'pong', host }),
    ).ping();
    expect(result).toEqual({ ok: true, value: host });
  });

  it('maps a missing host to HOST_NOT_FOUND', async () => {
    const result = await client(() =>
      Promise.reject(new Error('Specified native messaging host not found.')),
    ).open('https://example.com/', false);
    expect(result).toEqual({
      ok: false,
      error: {
        origin: 'client',
        code: 'HOST_NOT_FOUND',
        message: 'Specified native messaging host not found.',
      },
    });
  });

  it('maps a rejection that is not an Error', async () => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- browsers may reject with text
    const result = await client(() => Promise.reject('Native host has exited.')).ping();
    expect(result.ok ? null : result.error.code).toBe('HOST_EXITED');
  });

  it('returns host errors', async () => {
    const result = await client(() =>
      Promise.resolve({
        v: 1,
        id: ID,
        ok: false,
        error: { code: 'UNSUPPORTED_SCHEME', message: 'Only http and https URLs are allowed' },
      }),
    ).open('https://example.com/', false);
    expect(result).toEqual({
      ok: false,
      error: {
        origin: 'host',
        code: 'UNSUPPORTED_SCHEME',
        message: 'Only http and https URLs are allowed',
      },
    });
  });

  it('rejects malformed responses', async () => {
    const result = await client(() => Promise.resolve({ hello: 'world' })).ping();
    expect(result.ok ? null : result.error).toEqual({
      origin: 'client',
      code: 'HOST_PROTOCOL_MISMATCH',
      message: 'Response is not a protocol message',
    });
  });

  it('rejects a response of the wrong type', async () => {
    const opened = { v: 1, id: ID, ok: true, type: 'opened' };
    const pong = { v: 1, id: ID, ok: true, type: 'pong', host };
    const ping = await client(() => Promise.resolve(opened)).ping();
    const open = await client(() => Promise.resolve(pong)).open('https://example.com/', false);
    expect(ping.ok ? null : ping.error.message).toBe('Unexpected response type: opened');
    expect(open.ok ? null : open.error.message).toBe('Unexpected response type: pong');
  });

  it('times out when the host does not answer', async () => {
    const scheduler = new FakeScheduler();
    const pending = client(() => new Promise(() => undefined), scheduler).ping();

    scheduler.advance(HOST_RESPONSE_TIMEOUT_MS);

    const result = await pending;
    expect(result.ok ? null : result.error.code).toBe('HOST_TIMEOUT');
  });

  it('cancels the timer once the host answers', async () => {
    const scheduler = new FakeScheduler();
    await client(
      () => Promise.resolve({ v: 1, id: ID, ok: true, type: 'pong', host }),
      scheduler,
    ).ping();
    expect(scheduler.activeTimers).toBe(0);
  });
});
