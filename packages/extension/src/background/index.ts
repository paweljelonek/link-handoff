import { CachedConfigProvider, ConfigStore } from '../storage/configStore.ts';
import { HostStatusStore, readHostStatus } from '../storage/hostStatus.ts';
import { ActionController } from './action.ts';
import {
  chromeActionPort,
  chromeFrameLookup,
  chromeNativeSend,
  chromeStorageArea,
  chromeTabCloser,
  timeoutScheduler,
} from './adapters/chrome.ts';
import { HandoffController } from './handoffController.ts';
import { createConsoleLogger } from './logger.ts';
import { NativeHostClient } from './nativeHostClient.ts';
import { PendingTabs } from './pendingTabs.ts';

// Composition root: wires tested modules to browser APIs. Listeners are
// registered synchronously at start-up, as Manifest V3 service workers require.

const logger = createConsoleLogger(console);
const configStore = new ConfigStore(chromeStorageArea(chrome.storage.sync));
const sessionArea = chromeStorageArea(chrome.storage.session);
const configProvider = new CachedConfigProvider(configStore);
const action = new ActionController(
  configStore,
  async () => readHostStatus(await sessionArea.getAll()),
  chromeActionPort(chrome.action),
);
const controller = new HandoffController({
  config: configProvider,
  frames: chromeFrameLookup(chrome.webNavigation),
  tabs: chromeTabCloser(chrome.tabs),
  opener: new NativeHostClient(
    chromeNativeSend(chrome.runtime),
    () => crypto.randomUUID(),
    timeoutScheduler,
  ),
  status: new HostStatusStore(sessionArea, Date.now),
  pending: new PendingTabs(timeoutScheduler),
});

function track(event: string, outcome: Promise<unknown>): void {
  outcome.then(
    (result) => {
      logger.debug(event, result);
    },
    (error: unknown) => {
      logger.error(`${event} failed`, error);
    },
  );
}

chrome.webNavigation.onCreatedNavigationTarget.addListener((details) => {
  track('onCreatedNavigationTarget', controller.onCreatedNavigationTarget(details));
});

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  track('onBeforeNavigate', controller.onBeforeNavigate(details));
});

chrome.storage.onChanged.addListener((_changes, areaName) => {
  if (areaName === 'sync') {
    configProvider.invalidate();
  }
  if (areaName === 'sync' || areaName === 'session') {
    track('refresh action', action.refresh());
  }
});

chrome.action.onClicked.addListener(() => {
  track('toggle', action.toggle());
});

track('refresh action', action.refresh());
