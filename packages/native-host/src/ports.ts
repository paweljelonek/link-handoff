import type { Result } from '@link-handoff/core';

export interface OpenFailure {
  readonly message: string;
}

/** Opens a validated URL with the operating system's default handler. */
export interface UrlOpener {
  open(url: string): Promise<Result<void, OpenFailure>>;
}

/** Fields attached to a log line; values must not contain URLs unless debug logging is on. */
export type LogFields = Readonly<Record<string, string | number | boolean | null>>;

export interface Logger {
  info(event: string, fields?: LogFields): Promise<void>;
  error(event: string, fields?: LogFields): Promise<void>;
}
