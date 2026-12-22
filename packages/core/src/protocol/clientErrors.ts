import type { ClientErrorCode } from './messages.ts';

/**
 * Messages Chromium-based browsers report through `runtime.lastError` or a
 * rejected `sendNativeMessage` promise, mapped to client error codes.
 */
const KNOWN_BROWSER_ERRORS: readonly (readonly [string, ClientErrorCode])[] = [
  ['specified native messaging host not found', 'HOST_NOT_FOUND'],
  ['access to the specified native messaging host is forbidden', 'HOST_FORBIDDEN'],
  ['failed to start native messaging host', 'HOST_START_FAILED'],
  ['native host has exited', 'HOST_EXITED'],
  ['error when communicating with the native messaging host', 'HOST_COMMUNICATION_FAILED'],
];

export function classifyNativeMessagingError(message: string): ClientErrorCode {
  const lower = message.toLowerCase();
  const known = KNOWN_BROWSER_ERRORS.find(([text]) => lower.includes(text));
  return known === undefined ? 'HOST_UNKNOWN_ERROR' : known[1];
}
