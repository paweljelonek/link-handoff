import { describe, expect, it } from 'vitest';
import { classifyNativeMessagingError } from '../../src/protocol/clientErrors.ts';

describe('classifyNativeMessagingError', () => {
  it.each([
    ['Specified native messaging host not found.', 'HOST_NOT_FOUND'],
    ['Access to the specified native messaging host is forbidden.', 'HOST_FORBIDDEN'],
    ['Failed to start native messaging host.', 'HOST_START_FAILED'],
    ['Native host has exited.', 'HOST_EXITED'],
    ['Error when communicating with the native messaging host.', 'HOST_COMMUNICATION_FAILED'],
    ['SPECIFIED NATIVE MESSAGING HOST NOT FOUND', 'HOST_NOT_FOUND'],
    ['Something else', 'HOST_UNKNOWN_ERROR'],
  ])('%s -> %s', (message, code) => {
    expect(classifyNativeMessagingError(message)).toBe(code);
  });
});
