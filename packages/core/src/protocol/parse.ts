import { isRecord, type UnknownRecord } from '../guards.ts';
import { err, ok, type Result } from '../result.ts';
import {
  HOST_ERROR_CODES,
  type HostError,
  type HostErrorCode,
  type HostInfo,
  type HostResponse,
  type ProtocolRange,
} from './messages.ts';

function isVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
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
