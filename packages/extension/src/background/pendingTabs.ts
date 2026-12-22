import type { Scheduler } from './ports.ts';

/** How long a blank new tab is watched for its real address, in milliseconds. */
export const PENDING_NAVIGATION_TIMEOUT_MS = 5000;

interface PendingEntry {
  readonly sourceTabId: number;
  readonly cancel: () => void;
}

/**
 * New tabs that opened blank (`window.open('')`) and receive their address
 * later. Each is remembered with the tab that opened it until its first real
 * navigation or until the timeout passes.
 */
export class PendingTabs {
  readonly #entries = new Map<number, PendingEntry>();
  readonly #schedule: Scheduler;
  readonly #timeoutMs: number;

  constructor(schedule: Scheduler, timeoutMs: number = PENDING_NAVIGATION_TIMEOUT_MS) {
    this.#schedule = schedule;
    this.#timeoutMs = timeoutMs;
  }

  get size(): number {
    return this.#entries.size;
  }

  add(tabId: number, sourceTabId: number): void {
    this.#entries.get(tabId)?.cancel();
    const cancel = this.#schedule(() => {
      this.#entries.delete(tabId);
    }, this.#timeoutMs);
    this.#entries.set(tabId, { sourceTabId, cancel });
  }

  /** Returns and forgets the source tab of a pending tab, or `null` if the tab is not pending. */
  take(tabId: number): number | null {
    const entry = this.#entries.get(tabId);
    if (entry === undefined) {
      return null;
    }
    entry.cancel();
    this.#entries.delete(tabId);
    return entry.sourceTabId;
  }
}
