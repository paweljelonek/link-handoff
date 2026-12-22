import { ok, type Result } from '@link-handoff/core';
import { appendFile } from 'node:fs/promises';
import type { OpenFailure, UrlOpener } from '../ports.ts';

/** Test-build opener: appends each URL to a file instead of opening it. */
export class RecordingOpener implements UrlOpener {
  readonly #file: string;

  constructor(file: string) {
    this.#file = file;
  }

  async open(url: string): Promise<Result<void, OpenFailure>> {
    await appendFile(this.#file, `${url}\n`, 'utf8');
    return ok(undefined);
  }
}
