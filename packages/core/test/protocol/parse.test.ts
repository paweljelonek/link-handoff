import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '../../src/protocol/messages.ts';
import { parseResponse } from '../../src/protocol/parse.ts';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('protocol constants', () => {
  it('uses version 1', () => {
    expect(PROTOCOL_VERSION).toBe(1);
  });
});

describe('parseResponse', () => {
  const host = { version: '0.1.0', platform: 'linux', protocol: { min: 1, max: 1 } };

  it('reads a pong', () => {
    expect(parseResponse({ v: 1, id: ID, ok: true, type: 'pong', host }, ID)).toEqual({
      ok: true,
      value: { v: 1, id: ID, ok: true, type: 'pong', host },
    });
  });

  it('reads an opened response', () => {
    expect(parseResponse({ v: 1, id: ID, ok: true, type: 'opened', extra: 1 }, ID)).toEqual({
      ok: true,
      value: { v: 1, id: ID, ok: true, type: 'opened' },
    });
  });

  it('reads an error response, also one without a request id', () => {
    const error = { code: 'UNSUPPORTED_SCHEME', message: 'Only http and https' };
    expect(parseResponse({ v: 1, id: ID, ok: false, error }, ID)).toEqual({
      ok: true,
      value: { v: 1, id: ID, ok: false, error },
    });
    expect(parseResponse({ v: 1, id: null, ok: false, error }, ID)).toEqual({
      ok: true,
      value: { v: 1, id: null, ok: false, error },
    });
  });

  it('keeps the supported range of a version error and tolerates a missing message', () => {
    const error = { code: 'UNSUPPORTED_VERSION', protocol: { min: 2, max: 3 } };
    expect(parseResponse({ v: 2, id: ID, ok: false, error }, ID)).toEqual({
      ok: true,
      value: { v: 2, id: ID, ok: false, error: { ...error, message: '' } },
    });
  });

  it.each([
    [null],
    [{ id: ID, ok: true, type: 'opened' }],
    [{ v: 1, id: 'other', ok: true, type: 'opened' }],
    [{ v: 1, id: 'other', ok: false, error: { code: 'INTERNAL', message: '' } }],
    [{ v: 1, id: ID, ok: false, error: { code: 'NOPE', message: '' } }],
    [{ v: 1, id: ID, ok: false }],
    [{ v: 1, id: ID, type: 'opened' }],
    [{ v: 1, id: ID, ok: true, type: 'surprise' }],
    [{ v: 1, id: ID, ok: true, type: 'pong' }],
    [{ v: 1, id: ID, ok: true, type: 'pong', host: { ...host, protocol: { min: 1 } } }],
    [{ v: 1, id: ID, ok: true, type: 'pong', host: { ...host, version: 1 } }],
  ])('rejects %j as a protocol mismatch', (value) => {
    const result = parseResponse(value, ID);
    expect(result.ok ? 'OK' : result.error.code).toBe('HOST_PROTOCOL_MISMATCH');
  });
});
