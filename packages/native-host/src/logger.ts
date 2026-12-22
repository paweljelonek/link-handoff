import type { Platform } from '@link-handoff/core';
import { joinPath } from '@link-handoff/core';
import type { LogFields, Logger } from './ports.ts';

const KIBIBYTE = 1024;
const MAX_LOG_KIBIBYTES = 1024;
/** Size at which the log is rotated to `host.log.1`, in bytes. */
export const MAX_LOG_BYTES = MAX_LOG_KIBIBYTES * KIBIBYTE;
export const LOG_FILE_NAME = 'host.log';

/** File operations the logger needs, injectable for tests. */
export interface LogFileSystem {
  mkdir(path: string): Promise<void>;
  appendFile(path: string, text: string): Promise<void>;
  /** Size of the file in bytes, or `null` when it does not exist. */
  size(path: string): Promise<number | null>;
  rename(from: string, to: string): Promise<void>;
}

/**
 * Appends one line per event to a local log file and keeps one rotated copy.
 * Logging problems are reported on stderr and never fail a request.
 */
export class FileLogger implements Logger {
  readonly #fs: LogFileSystem;
  readonly #dir: string;
  readonly #file: string;
  readonly #now: () => Date;
  readonly #reportFailure: (message: string) => void;

  constructor(
    fs: LogFileSystem,
    platform: Platform,
    dir: string,
    now: () => Date,
    reportFailure: (message: string) => void,
  ) {
    this.#fs = fs;
    this.#dir = dir;
    this.#file = joinPath(platform, dir, LOG_FILE_NAME);
    this.#now = now;
    this.#reportFailure = reportFailure;
  }

  info(event: string, fields: LogFields = {}): Promise<void> {
    return this.#write('INFO', event, fields);
  }

  error(event: string, fields: LogFields = {}): Promise<void> {
    return this.#write('ERROR', event, fields);
  }

  async #write(level: string, event: string, fields: LogFields): Promise<void> {
    const line = `${this.#now().toISOString()} ${level} ${event} ${JSON.stringify(fields)}\n`;
    try {
      await this.#fs.mkdir(this.#dir);
      const size = await this.#fs.size(this.#file);
      if (size !== null && size >= MAX_LOG_BYTES) {
        await this.#fs.rename(this.#file, `${this.#file}.1`);
      }
      await this.#fs.appendFile(this.#file, line);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);
      this.#reportFailure(`Link Handoff: cannot write log ${this.#file}: ${reason}\n`);
    }
  }
}
