/** Major protocol version spoken by this build. Backward compatible additions keep it. */
export const PROTOCOL_VERSION = 1;

export interface ProtocolRange {
  readonly min: number;
  readonly max: number;
}

export const SUPPORTED_PROTOCOL: ProtocolRange = { min: PROTOCOL_VERSION, max: PROTOCOL_VERSION };

const KIBIBYTE = 1024;
const MEBIBYTE = KIBIBYTE * KIBIBYTE;
const MAX_REQUEST_KIBIBYTES = 64;

/** Largest request the native host accepts, in bytes. Requests are tiny; anything bigger is abuse. */
export const MAX_REQUEST_BYTES = MAX_REQUEST_KIBIBYTES * KIBIBYTE;
/** Largest message a native host may send to the browser, in bytes (browser limit). */
export const MAX_RESPONSE_BYTES = MEBIBYTE;

/** Request ids: up to 64 letters, digits or hyphens; `crypto.randomUUID()` fits. */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

/** Errors reported by the native host in an error response. */
export const HOST_ERROR_CODES = [
  'BAD_FRAME',
  'MESSAGE_TOO_LARGE',
  'BAD_JSON',
  'BAD_REQUEST',
  'UNSUPPORTED_VERSION',
  'UNKNOWN_TYPE',
  'INVALID_URL',
  'UNSUPPORTED_SCHEME',
  'URL_TOO_LONG',
  'URL_FORBIDDEN_CHARS',
  'URL_HAS_CREDENTIALS',
  'OPEN_FAILED',
  'INTERNAL',
] as const;
export type HostErrorCode = (typeof HOST_ERROR_CODES)[number];

/** Errors detected by the extension while talking to the native host. */
export const CLIENT_ERROR_CODES = [
  'HOST_NOT_FOUND',
  'HOST_FORBIDDEN',
  'HOST_START_FAILED',
  'HOST_EXITED',
  'HOST_COMMUNICATION_FAILED',
  'HOST_TIMEOUT',
  'HOST_PROTOCOL_MISMATCH',
  'HOST_UNKNOWN_ERROR',
] as const;
export type ClientErrorCode = (typeof CLIENT_ERROR_CODES)[number];

interface RequestBase {
  readonly v: number;
  readonly id: string;
  /** Asks the host to log this request in detail. */
  readonly debug?: boolean;
}

export interface PingRequest extends RequestBase {
  readonly type: 'ping';
}

export interface OpenRequest extends RequestBase {
  readonly type: 'open';
  readonly url: string;
}

export type HostRequest = PingRequest | OpenRequest;

export interface HostInfo {
  readonly version: string;
  readonly platform: string;
  readonly protocol: ProtocolRange;
}

export interface PongResponse {
  readonly v: number;
  readonly id: string;
  readonly ok: true;
  readonly type: 'pong';
  readonly host: HostInfo;
}

export interface OpenedResponse {
  readonly v: number;
  readonly id: string;
  readonly ok: true;
  readonly type: 'opened';
}

export interface HostError {
  readonly code: HostErrorCode;
  readonly message: string;
  /** Present with `UNSUPPORTED_VERSION`: the versions the host speaks. */
  readonly protocol?: ProtocolRange;
}

export interface ErrorResponse {
  readonly v: number;
  /** `null` when the request was unreadable. */
  readonly id: string | null;
  readonly ok: false;
  readonly error: HostError;
}

export type HostResponse = PongResponse | OpenedResponse | ErrorResponse;

export function errorResponse(id: string | null, error: HostError): ErrorResponse {
  return { v: PROTOCOL_VERSION, id, ok: false, error };
}
