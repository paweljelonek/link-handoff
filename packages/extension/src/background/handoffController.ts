import {
  classifyNavigation,
  isPendingTarget,
  type IgnoreReason,
  type KeepReason,
} from '@link-handoff/core';
import type { PendingTabs } from './pendingTabs.ts';
import type {
  CompiledConfigProvider,
  CreatedTargetDetails,
  FrameLookup,
  HandoffError,
  HostStatusReporter,
  NavigationDetails,
  TabCloser,
  UrlOpener,
} from './ports.ts';

export interface HandoffDependencies {
  readonly config: CompiledConfigProvider;
  readonly frames: FrameLookup;
  readonly tabs: TabCloser;
  readonly opener: UrlOpener;
  readonly status: HostStatusReporter;
  readonly pending: PendingTabs;
}

/** What happened to a navigation; used for logging and tests. */
export type HandoffOutcome =
  | {
      readonly kind: 'ignored';
      readonly reason: IgnoreReason | 'not-main-frame' | 'not-pending' | 'source-gone';
    }
  | { readonly kind: 'kept'; readonly reason: KeepReason }
  | { readonly kind: 'pending' }
  | { readonly kind: 'handed-off'; readonly tabClosed: boolean }
  | { readonly kind: 'failed'; readonly error: HandoffError };

const MAIN_FRAME_ID = 0;

/**
 * Hands external links opened from configured sources over to the native
 * host and closes the browser tab once the host confirms. On any failure the
 * tab stays open, so the link still works in the browser.
 */
export class HandoffController {
  readonly #deps: HandoffDependencies;

  constructor(deps: HandoffDependencies) {
    this.#deps = deps;
  }

  async onCreatedNavigationTarget(details: CreatedTargetDetails): Promise<HandoffOutcome> {
    if (isPendingTarget(details.url)) {
      // Recorded before any await, so a navigation that follows at once is not missed.
      this.#deps.pending.add(details.tabId, details.sourceTabId);
      return { kind: 'pending' };
    }
    return this.#process(details.tabId, details.sourceTabId, details.url);
  }

  async onBeforeNavigate(details: NavigationDetails): Promise<HandoffOutcome> {
    if (details.frameId !== MAIN_FRAME_ID) {
      return { kind: 'ignored', reason: 'not-main-frame' };
    }
    const sourceTabId = this.#deps.pending.take(details.tabId);
    if (sourceTabId === null) {
      return { kind: 'ignored', reason: 'not-pending' };
    }
    if (isPendingTarget(details.url)) {
      this.#deps.pending.add(details.tabId, sourceTabId);
      return { kind: 'pending' };
    }
    return this.#process(details.tabId, sourceTabId, details.url);
  }

  async #process(tabId: number, sourceTabId: number, targetUrl: string): Promise<HandoffOutcome> {
    const { config, frames, opener, status, tabs } = this.#deps;
    const compiled = await config.current();
    if (!compiled.enabled) {
      return { kind: 'ignored', reason: 'disabled' };
    }
    const sourceUrl = await frames.mainFrameUrl(sourceTabId);
    if (sourceUrl === null) {
      return { kind: 'ignored', reason: 'source-gone' };
    }

    const decision = classifyNavigation(compiled, sourceUrl, targetUrl);
    switch (decision.kind) {
      case 'ignore':
        return { kind: 'ignored', reason: decision.reason };
      case 'keep':
        return { kind: 'kept', reason: decision.reason };
      case 'handoff': {
        const opened = await opener.open(decision.url, compiled.debugLogging);
        if (!opened.ok) {
          await status.reportFailure(opened.error);
          return { kind: 'failed', error: opened.error };
        }
        await status.reportSuccess();
        return { kind: 'handed-off', tabClosed: await tabs.closeTab(tabId) };
      }
    }
  }
}
