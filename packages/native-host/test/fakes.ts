import { err, ok, type Result } from '@link-handoff/core';
import type { LogFields, Logger, OpenFailure, UrlOpener } from '../src/ports.ts';

export class MemoryLogger implements Logger {
  readonly lines: string[] = [];

  info(event: string, fields: LogFields = {}): Promise<void> {
    this.lines.push(`INFO ${event} ${JSON.stringify(fields)}`);
    return Promise.resolve();
  }

  error(event: string, fields: LogFields = {}): Promise<void> {
    this.lines.push(`ERROR ${event} ${JSON.stringify(fields)}`);
    return Promise.resolve();
  }
}

export class FakeOpener implements UrlOpener {
  readonly opened: string[] = [];
  failure: string | null = null;

  open(url: string): Promise<Result<void, OpenFailure>> {
    if (this.failure !== null) {
      return Promise.resolve(err({ message: this.failure }));
    }
    this.opened.push(url);
    return Promise.resolve(ok(undefined));
  }
}
