import type { ClientErrorCode, CompiledConfig, HostErrorCode, Result } from '@link-handoff/core';

/** A new tab or window created to host a navigation started in another tab. */
export interface CreatedTargetDetails {
  readonly sourceTabId: number;
  readonly tabId: number;
  readonly url: string;
}

/** A navigation about to start in a frame of a tab. */
export interface NavigationDetails {
  readonly tabId: number;
  /** 0 for the main frame. */
  readonly frameId: number;
  readonly url: string;
}

export interface FrameLookup {
  /** URL of the tab's main frame, or `null` when the tab no longer exists. */
  mainFrameUrl(tabId: number): Promise<string | null>;
}

export interface TabCloser {
  /** Closes a tab; resolves to `false` when the tab was already gone. */
  closeTab(tabId: number): Promise<boolean>;
}

/** Runs a callback once after a delay; the returned function cancels it. */
export type Scheduler = (callback: () => void, delayMs: number) => () => void;

export type HandoffError =
  | { readonly origin: 'client'; readonly code: ClientErrorCode; readonly message: string }
  | { readonly origin: 'host'; readonly code: HostErrorCode; readonly message: string };

export interface UrlOpener {
  /** Asks the native host to open the URL in the default browser. */
  open(url: string, debug: boolean): Promise<Result<void, HandoffError>>;
}

export interface HostStatusReporter {
  reportSuccess(): Promise<void>;
  reportFailure(error: HandoffError): Promise<void>;
}

export interface CompiledConfigProvider {
  current(): Promise<CompiledConfig>;
}
