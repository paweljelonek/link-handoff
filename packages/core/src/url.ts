import { err, ok, type Result } from './result.ts';

/**
 * Longest URL accepted for handoff, in characters. Long enough for real links
 * (including Safe Links wrappers), far below the Windows command line limit of
 * 32 767 characters.
 */
export const MAX_URL_LENGTH = 8192;

export const OPENABLE_PROTOCOLS: readonly string[] = ['http:', 'https:'];

export type UrlValidationErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_SCHEME'
  | 'URL_TOO_LONG'
  | 'URL_FORBIDDEN_CHARS'
  | 'URL_HAS_CREDENTIALS';

export interface UrlValidationError {
  readonly code: UrlValidationErrorCode;
  readonly message: string;
}

/**
 * Control characters and whitespace in the raw input. The URL parser silently
 * strips tabs and line breaks, so they are rejected before parsing instead.
 */
// eslint-disable-next-line no-control-regex -- matching control characters is the purpose
const RAW_FORBIDDEN = /[\x00-\x20\x7f-\x9f\u{2028}\u{2029}]/u;

/**
 * The serialized URL handed to the operating system must be printable ASCII
 * without quotes, angle brackets, backslashes or backticks: characters that
 * could change how a command line is split or interpreted.
 */
const SERIALIZED_ALLOWED = /^[\x21\x23-\x3b\x3d\x3f-\x5b\x5d-\x5f\x61-\x7e]+$/u;

function failure(code: UrlValidationErrorCode, message: string): Result<never, UrlValidationError> {
  return err({ code, message });
}

/**
 * Validates a URL that is about to be opened by the operating system and
 * returns its normalised serialization, which is the only form passed on.
 */
export function validateOpenableUrl(input: unknown): Result<string, UrlValidationError> {
  if (typeof input !== 'string' || input === '') {
    return failure('INVALID_URL', 'URL must be a non-empty string');
  }
  if (input.length > MAX_URL_LENGTH) {
    return failure('URL_TOO_LONG', `URL is longer than ${String(MAX_URL_LENGTH)} characters`);
  }
  if (RAW_FORBIDDEN.test(input)) {
    return failure('URL_FORBIDDEN_CHARS', 'URL contains whitespace or control characters');
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return failure('INVALID_URL', 'URL cannot be parsed');
  }

  if (!OPENABLE_PROTOCOLS.includes(url.protocol)) {
    return failure('UNSUPPORTED_SCHEME', 'Only http and https URLs are allowed');
  }
  if (url.username !== '' || url.password !== '') {
    return failure('URL_HAS_CREDENTIALS', 'URLs with embedded credentials are not allowed');
  }

  const serialized = url.href;
  if (serialized.length > MAX_URL_LENGTH) {
    return failure('URL_TOO_LONG', `URL is longer than ${String(MAX_URL_LENGTH)} characters`);
  }
  if (!SERIALIZED_ALLOWED.test(serialized)) {
    return failure('URL_FORBIDDEN_CHARS', 'URL contains characters that are not allowed');
  }
  return ok(serialized);
}
