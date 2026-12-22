import { NATIVE_HOST_NAME } from '@link-handoff/core';
import type { KeyValueArea } from '../../storage/keyValueArea.ts';
import type { ActionPort, IconState } from '../action.ts';
import type { NativeSend } from '../nativeHostClient.ts';
import type { FrameLookup, Scheduler, TabCloser } from '../ports.ts';

const MAIN_FRAME_ID = 0;
/** Chromium's error when a tab id does not exist (any longer). */
const NO_TAB_ERROR = /no tab with id/i;

export function chromeFrameLookup(
  webNavigation: Pick<typeof chrome.webNavigation, 'getFrame'>,
): FrameLookup {
  return {
    async mainFrameUrl(tabId) {
      try {
        const frame = await webNavigation.getFrame({ tabId, frameId: MAIN_FRAME_ID });
        return frame?.url ?? null;
      } catch (error: unknown) {
        // A closed tab is an expected state, reported as "no URL"; anything else is a bug.
        if (error instanceof Error && NO_TAB_ERROR.test(error.message)) {
          return null;
        }
        throw error;
      }
    },
  };
}

export function chromeTabCloser(tabs: Pick<typeof chrome.tabs, 'remove'>): TabCloser {
  return {
    async closeTab(tabId) {
      try {
        await tabs.remove(tabId);
        return true;
      } catch (error: unknown) {
        if (error instanceof Error && NO_TAB_ERROR.test(error.message)) {
          return false;
        }
        throw error;
      }
    },
  };
}

export function chromeStorageArea(area: chrome.storage.StorageArea): KeyValueArea {
  return {
    getAll: () => area.get(null),
    set: (items) => area.set(items),
    remove: (keys) => area.remove([...keys]),
  };
}

export function chromeNativeSend(
  runtime: Pick<typeof chrome.runtime, 'sendNativeMessage'>,
): NativeSend {
  return (message) => runtime.sendNativeMessage(NATIVE_HOST_NAME, message) as Promise<unknown>;
}

export const timeoutScheduler: Scheduler = (callback, delayMs) => {
  const handle = setTimeout(callback, delayMs);
  return () => {
    clearTimeout(handle);
  };
};

const TOOLBAR_ICON_SMALL = 16;
const TOOLBAR_ICON_LARGE = 32;
const ICON_SIZES = [TOOLBAR_ICON_SMALL, TOOLBAR_ICON_LARGE] as const;

function iconPaths(state: IconState): Record<string, string> {
  return Object.fromEntries(
    ICON_SIZES.map((size) => [String(size), `icons/icon-${state}-${String(size)}.png`]),
  );
}

export function chromeActionPort(
  action: Pick<
    typeof chrome.action,
    'setIcon' | 'setBadgeText' | 'setBadgeBackgroundColor' | 'setTitle'
  >,
): ActionPort {
  return {
    async apply(appearance) {
      await Promise.all([
        action.setIcon({ path: iconPaths(appearance.icon) }),
        action.setBadgeText({ text: appearance.badgeText }),
        action.setBadgeBackgroundColor({ color: appearance.badgeColor }),
        action.setTitle({ title: appearance.title }),
      ]);
    },
  };
}
