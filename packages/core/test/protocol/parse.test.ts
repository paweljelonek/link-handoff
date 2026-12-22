import { describe, expect, it } from 'vitest';
import {
  MAX_REQUEST_BYTES,
  MAX_RESPONSE_BYTES,
  PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL,
  errorResponse,
} from '../../src/protocol/messages.ts';
import { parseRequest, parseResponse } from '../../src/protocol/parse.ts';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('protocol constants', () => {
  it('uses version 1 and the browser size limits', () => {
    expect(PROTOCOL_VERSION).toBe(1);
    expect(SUPPORTED_PROTOCOL).toEqual({ min: 1, max: 1 });
    expect(MAX_REQUEST_BYTES).toBe(65_536);
    expect(MAX_RESPONSE_BYTES).toBe(1_048_576);
  });

  it('builds error responses', () => {
    expect(errorResponse(null, { code: 'BAD_JSON', message: 'x' })).toEqual({
      v: 1,
      id: null,
      ok: false,
      error: { code: 'BAD_JSON', message: 'x' },
    });
  });
});

describe('parseRequest', () => {
  it('reads a ping', () => {
    expect(parseRequest({ v: 1, id: ID, type: 'ping' })).toEqual({
      ok: true,
      value: { v: 1, id: ID, type: 'ping' },
    });
  });

  it('reads an open request with the debug flag and drops unknown fields', () => {
    expect(
      parseRequest({ v: 1, id: ID, type: 'open', url: 'https://example.com/', debug: true, x: 1 }),
    ).toEqual({
      ok: true,
      value: { v: 1, id: ID, type: 'open', url: 'https://example.com/', debug: true },
    });
  });

  it.each([
    [null, null, 'BAD_REQUEST'],
    [[], null, 'BAD_REQUEST'],
    [{ v: 1, type: 'ping' }, null, 'BAD_REQUEST'],
    [{ v: 1, id: '', type: 'ping' }, null, 'BAD_REQUEST'],
    [{ v: 1, id: 'a b', type: 'ping' }, null, 'BAD_REQUEST'],
    [{ v: 1, id: 'x'.repeat(65), type: 'ping' }, null, 'BAD_REQUEST'],
    [{ id: ID, type: 'ping' }, ID, 'BAD_REQUEST'],
    [{ v: '1', id: ID, type: 'ping' }, ID, 'BAD_REQUEST'],
    [{ v: 1.5, id: ID, type: 'ping' }, ID, 'BAD_REQUEST'],
    [{ v: 0, id: ID, type: 'ping' }, ID, 'BAD_REQUEST'],
    [{ v: 1, id: ID, type: 'ping', debug: 'yes' }, ID, 'BAD_REQUEST'],
    [{ v: 1, id: ID }, ID, 'BAD_REQUEST'],
    [{ v: 1, id: ID, type: 'open' }, ID, 'BAD_REQUEST'],
    [{ v: 1, id: ID, type: 'open', url: 42 }, ID, 'BAD_REQUEST'],
    [{ v: 1, id: ID, type: 'shell', command: 'rm' }, ID, 'UNKNOWN_TYPE'],
  ])('rejects %j', (value, id, code) => {
    const result = parseRequest(value);
    expect(result.ok ? null : { id: result.error.id, code: result.error.code }).toEqual({
      id,
      code,
    });
  });

  it('reports an unsupported version with the supported range', () => {
    expect(parseRequest({ v: 2, id: ID, type: 'ping' })).toEqual({
      ok: false,
      error: {
        id: ID,
        code: 'UNSUPPORTED_VERSION',
        message: 'Protocol version 2 is not supported',
        protocol: { min: 1, max: 1 },
      },
    });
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
