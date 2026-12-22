import {
  compileConfig,
  createDefaultConfig,
  err,
  ok,
  type CompiledConfig,
  type Config,
  type Result,
} from '@link-handoff/core';
import type {
  CompiledConfigProvider,
  FrameLookup,
  HandoffError,
  HostStatusReporter,
  Scheduler,
  TabCloser,
  UrlOpener,
} from '../../src/background/ports.ts';

/** Scheduler whose callbacks run only when the test advances time. */
export class FakeScheduler {
  now = 0;
  readonly #timers: { at: number; callback: () => void; active: boolean }[] = [];

  readonly schedule: Scheduler = (callback, delayMs) => {
    const timer = { at: this.now + delayMs, callback, active: true };
    this.#timers.push(timer);
    return () => {
      timer.active = false;
    };
  };

  get activeTimers(): number {
    return this.#timers.filter((timer) => timer.active).length;
  }

  advance(ms: number): void {
    this.now += ms;
    for (const timer of this.#timers) {
      if (timer.active && timer.at <= this.now) {
        timer.active = false;
        timer.callback();
      }
    }
  }
}

export class FakeConfig implements CompiledConfigProvider {
  compiled: CompiledConfig;

  constructor(changes: Partial<Config> = {}) {
    this.compiled = compileConfig({ ...createDefaultConfig(), ...changes });
  }

  current(): Promise<CompiledConfig> {
    return Promise.resolve(this.compiled);
  }
}

export class FakeFrames implements FrameLookup {
  readonly urls = new Map<number, string>();

  mainFrameUrl(tabId: number): Promise<string | null> {
    return Promise.resolve(this.urls.get(tabId) ?? null);
  }
}

export class FakeTabs implements TabCloser {
  readonly open = new Set<number>();
  readonly closed: number[] = [];

  closeTab(tabId: number): Promise<boolean> {
    this.closed.push(tabId);
    return Promise.resolve(this.open.delete(tabId));
  }
}

export class FakeOpener implements UrlOpener {
  readonly calls: { url: string; debug: boolean }[] = [];
  failure: HandoffError | null = null;

  open(url: string, debug: boolean): Promise<Result<void, HandoffError>> {
    this.calls.push({ url, debug });
    return Promise.resolve(this.failure === null ? ok(undefined) : err(this.failure));
  }
}

export class FakeStatus implements HostStatusReporter {
  readonly reports: (HandoffError | 'ok')[] = [];

  reportSuccess(): Promise<void> {
    this.reports.push('ok');
    return Promise.resolve();
  }

  reportFailure(error: HandoffError): Promise<void> {
    this.reports.push(error);
    return Promise.resolve();
  }
}
