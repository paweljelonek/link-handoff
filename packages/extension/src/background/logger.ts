/** Logs to the service worker console (visible from edge://extensions); never sent anywhere. */
export interface Logger {
  debug(message: string, details?: unknown): void;
  error(message: string, details?: unknown): void;
}

const PREFIX = '[Link Handoff]';

export function createConsoleLogger(target: Pick<Console, 'debug' | 'error'>): Logger {
  return {
    debug: (message, details) => {
      target.debug(PREFIX, message, details ?? '');
    },
    error: (message, details) => {
      target.error(PREFIX, message, details ?? '');
    },
  };
}
