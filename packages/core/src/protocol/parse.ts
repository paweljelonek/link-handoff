import { isRecord, type UnknownRecord } from '../guards.ts';
import { err, ok, type Result } from '../result.ts';
import {
  HOST_ERROR_CODES,
  REQUEST_ID_PATTERN,
  SUPPORTED_PROTOCOL,
  type HostError,
  type HostErrorCode,
  type HostInfo,
  type HostRequest,
  type HostResponse,
  type ProtocolRange,
} from './messages.ts';

export interface RequestError extends HostError {
  /** Id of the rejected request, when it could be read. */
  readonly id: string | null;
}

function isRequestId(value: unknown): value is string {
  return typeof value === 'string' && REQUEST_ID_PATTERN.test(value);
}

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** Reads a request sent by the extension. URLs are validated by the handler, not here. */
export function parseRequest(value: unknown): Result<HostRequest, RequestError> {
  if (!isRecord(value)) {
    return err({ id: null, code: 'BAD_REQUEST', message: 'Request must be an object' });
  }
  const { id, v, type, debug } = value;
  if (!isRequestId(id)) {
    return err({ id: null, code: 'BAD_REQUEST', message: 'Request id is missing or invalid' });
  }
  const fail = (
    code: HostErrorCode,
    message: string,
    extra: { protocol?: ProtocolRange } = {},
  ): Result<never, RequestError> => err({ id, code, message, ...extra });

  if (!isVersion(v)) {
    return fail('BAD_REQUEST', 'Protocol version is missing or invalid');
  }
  if (v < SUPPORTED_PROTOCOL.min || v > SUPPORTED_PROTOCOL.max) {
    return fail('UNSUPPORTED_VERSION', `Protocol version ${String(v)} is not supported`, {
      protocol: SUPPORTED_PROTOCOL,
    });
  }
  if (debug !== undefined && typeof debug !== 'boolean') {
    return fail('BAD_REQUEST', 'debug must be true or false');
  }
  const base = debug === undefined ? { v, id } : { v, id, debug };

  if (typeof type !== 'string') {
    return fail('BAD_REQUEST', 'Request type is missing');
  }
  switch (type) {
    case 'ping':
      return ok({ ...base, type });
    case 'open': {
      const { url } = value;
      if (typeof url !== 'string') {
        return fail('BAD_REQUEST', 'url must be text');
      }
      return ok({ ...base, type, url });
    }
    default:
      return fail('UNKNOWN_TYPE', 'Unknown request type');
  }
}

export interface ResponseError {
  readonly code: 'HOST_PROTOCOL_MISMATCH';
  readonly message: string;
}

function isProtocolRange(value: unknown): value is ProtocolRange {
  return isRecord(value) && isVersion(value['min']) && isVersion(value['max']);
}

function isHostInfo(value: unknown): value is HostInfo {
  return (
    isRecord(value) &&
    typeof value['version'] === 'string' &&
    typeof value['platform'] === 'string' &&
    isProtocolRange(value['protocol'])
  );
}

function isHostErrorCode(value: unknown): value is HostErrorCode {
  return HOST_ERROR_CODES.some((code) => code === value);
}

function readHostError(value: unknown): HostError | null {
  if (!isRecord(value) || !isHostErrorCode(value['code'])) {
    return null;
  }
  const message = typeof value['message'] === 'string' ? value['message'] : '';
  const protocol = value['protocol'];
  return isProtocolRange(protocol)
    ? { code: value['code'], message, protocol }
    : { code: value['code'], message };
}

function readSuccess(value: UnknownRecord, v: number, id: string): HostResponse | null {
  switch (value['type']) {
    case 'pong': {
      const host = value['host'];
      return isHostInfo(host) ? { v, id, ok: true, type: 'pong', host } : null;
    }
    case 'opened':
      return { v, id, ok: true, type: 'opened' };
    default:
      return null;
  }
}

/** Reads the host's response to the request with `expectedId`. */
export function parseResponse(
  value: unknown,
  expectedId: string,
): Result<HostResponse, ResponseError> {
  const mismatch = (message: string): Result<never, ResponseError> =>
    err({ code: 'HOST_PROTOCOL_MISMATCH', message });

  if (!isRecord(value) || !isVersion(value['v'])) {
    return mismatch('Response is not a protocol message');
  }
  const { v, id } = value;
  if (value['ok'] === false) {
    const error = readHostError(value['error']);
    if (error === null) {
      return mismatch('Error response has no valid error');
    }
    if (id !== expectedId && id !== null) {
      return mismatch('Response id does not match the request');
    }
    return ok({ v, id, ok: false, error });
  }
  if (id !== expectedId) {
    return mismatch('Response id does not match the request');
  }
  if (value['ok'] !== true) {
    return mismatch('Response has no ok flag');
  }
  const success = readSuccess(value, v, expectedId);
  return success === null ? mismatch('Response type is unknown or incomplete') : ok(success);
}
