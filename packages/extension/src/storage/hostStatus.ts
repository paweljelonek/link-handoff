import { isRecord } from '@link-handoff/core';
import type { HandoffError, HostStatusReporter } from '../background/ports.ts';
import type { KeyValueArea } from './keyValueArea.ts';

export const HOST_STATUS_KEY = 'hostStatus';

/** Result of the latest exchange with the native host. */
export type HostStatus =
  | { readonly state: 'unknown' }
  | { readonly state: 'ok'; readonly at: number }
  | { readonly state: 'error'; readonly error: HandoffError; readonly at: number };

export function readHostStatus(items: Readonly<Record<string, unknown>>): HostStatus {
  const value = items[HOST_STATUS_KEY];
  if (!isRecord(value) || typeof value['at'] !== 'number') {
    return { state: 'unknown' };
  }
  const error = value['error'];
  if (value['state'] === 'ok') {
    return { state: 'ok', at: value['at'] };
  }
  if (value['state'] === 'error' && isRecord(error)) {
    // Written only by this module, so the stored error has the HandoffError shape.
    return { state: 'error', error: error as unknown as HandoffError, at: value['at'] };
  }
  return { state: 'unknown' };
}

/**
 * Keeps the host status in session storage, where the action icon and the
 * options page read it. Repeated successes are not written again.
 */
export class HostStatusStore implements HostStatusReporter {
  readonly #area: KeyValueArea;
  readonly #now: () => number;
  #lastState: HostStatus['state'] = 'unknown';

  constructor(area: KeyValueArea, now: () => number) {
    this.#area = area;
    this.#now = now;
  }

  async reportSuccess(): Promise<void> {
    if (this.#lastState === 'ok') {
      return;
    }
    this.#lastState = 'ok';
    await this.#area.set({ [HOST_STATUS_KEY]: { state: 'ok', at: this.#now() } });
  }

  async reportFailure(error: HandoffError): Promise<void> {
    this.#lastState = 'error';
    await this.#area.set({ [HOST_STATUS_KEY]: { state: 'error', error, at: this.#now() } });
  }
}
