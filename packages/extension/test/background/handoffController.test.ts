import { describe, expect, it } from 'vitest';
import { HandoffController } from '../../src/background/handoffController.ts';
import { PendingTabs } from '../../src/background/pendingTabs.ts';
import type { HandoffError } from '../../src/background/ports.ts';
import {
  FakeConfig,
  FakeFrames,
  FakeOpener,
  FakeScheduler,
  FakeStatus,
  FakeTabs,
} from './fakes.ts';

const TEAMS_TAB = 1;
const OTHER_TAB = 2;
const NEW_TAB = 10;

function setup(config = new FakeConfig()) {
  const frames = new FakeFrames();
  frames.urls.set(TEAMS_TAB, 'https://teams.microsoft.com/v2/');
  frames.urls.set(OTHER_TAB, 'https://example.org/');
  const tabs = new FakeTabs();
  tabs.open.add(NEW_TAB);
  const opener = new FakeOpener();
  const status = new FakeStatus();
  const scheduler = new FakeScheduler();
  const pending = new PendingTabs(scheduler.schedule);
  const controller = new HandoffController({ config, frames, tabs, opener, status, pending });
  return { controller, config, frames, tabs, opener, status, scheduler, pending };
}

const hostMissing: HandoffError = {
  origin: 'client',
  code: 'HOST_NOT_FOUND',
  message: 'Specified native messaging host not found.',
};

describe('HandoffController.onCreatedNavigationTarget', () => {
  it('hands an external link from Teams off and closes the new tab', async () => {
    const { controller, opener, tabs, status } = setup();

    const outcome = await controller.onCreatedNavigationTarget({
      sourceTabId: TEAMS_TAB,
      tabId: NEW_TAB,
      url: 'https://example.com/page',
    });

    expect(outcome).toEqual({ kind: 'handed-off', tabClosed: true });
    expect(opener.calls).toEqual([{ url: 'https://example.com/page', debug: false }]);
    expect(tabs.closed).toEqual([NEW_TAB]);
    expect(status.reports).toEqual(['ok']);
  });

  it('passes the debug logging setting to the host', async () => {
    const { controller, opener } = setup(new FakeConfig({ debugLogging: true }));

    await controller.onCreatedNavigationTarget({
      sourceTabId: TEAMS_TAB,
      tabId: NEW_TAB,
      url: 'https://example.com/',
    });

    expect(opener.calls).toEqual([{ url: 'https://example.com/', debug: true }]);
  });

  it('reports a tab the user already closed', async () => {
    const { controller, tabs } = setup();
    tabs.open.clear();

    const outcome = await controller.onCreatedNavigationTarget({
      sourceTabId: TEAMS_TAB,
      tabId: NEW_TAB,
      url: 'https://example.com/',
    });

    expect(outcome).toEqual({ kind: 'handed-off', tabClosed: false });
  });

  it('leaves the tab open and reports the error when the host fails', async () => {
    const { controller, opener, tabs, status } = setup();
    opener.failure = hostMissing;

    const outcome = await controller.onCreatedNavigationTarget({
      sourceTabId: TEAMS_TAB,
      tabId: NEW_TAB,
      url: 'https://example.com/',
    });

    expect(outcome).toEqual({ kind: 'failed', error: hostMissing });
    expect(tabs.closed).toEqual([]);
    expect(status.reports).toEqual([hostMissing]);
  });

  it('keeps internal Teams links in the browser', async () => {
    const { controller, opener, tabs } = setup();

    const outcome = await controller.onCreatedNavigationTarget({
      sourceTabId: TEAMS_TAB,
      tabId: NEW_TAB,
      url: 'https://teams.microsoft.com/l/chat/0/0',
    });

    expect(outcome).toEqual({ kind: 'kept', reason: 'internal' });
    expect(opener.calls).toEqual([]);
    expect(tabs.closed).toEqual([]);
  });

  it('ignores tabs opened from other sites', async () => {
    const { controller, opener } = setup();

    const outcome = await controller.onCreatedNavigationTarget({
      sourceTabId: OTHER_TAB,
      tabId: NEW_TAB,
      url: 'https://example.com/',
    });

    expect(outcome).toEqual({ kind: 'ignored', reason: 'source-not-configured' });
    expect(opener.calls).toEqual([]);
  });

  it('ignores everything when disabled, without looking up the source', async () => {
    const { controller, frames } = setup(new FakeConfig({ enabled: false }));
    frames.urls.clear();

    const outcome = await controller.onCreatedNavigationTarget({
      sourceTabId: TEAMS_TAB,
      tabId: NEW_TAB,
      url: 'https://example.com/',
    });

    expect(outcome).toEqual({ kind: 'ignored', reason: 'disabled' });
  });

  it('ignores the tab when the source tab is gone', async () => {
    const { controller, frames } = setup();
    frames.urls.delete(TEAMS_TAB);

    const outcome = await controller.onCreatedNavigationTarget({
      sourceTabId: TEAMS_TAB,
      tabId: NEW_TAB,
      url: 'https://example.com/',
    });

    expect(outcome).toEqual({ kind: 'ignored', reason: 'source-gone' });
  });

  it('waits for the address of a blank new tab', async () => {
    const { controller, pending, opener } = setup();

    const outcome = await controller.onCreatedNavigationTarget({
      sourceTabId: TEAMS_TAB,
      tabId: NEW_TAB,
      url: 'about:blank',
    });

    expect(outcome).toEqual({ kind: 'pending' });
    expect(pending.size).toBe(1);
    expect(opener.calls).toEqual([]);
  });
});

describe('HandoffController.onBeforeNavigate', () => {
  async function openBlank(context: ReturnType<typeof setup>): Promise<void> {
    await context.controller.onCreatedNavigationTarget({
      sourceTabId: TEAMS_TAB,
      tabId: NEW_TAB,
      url: '',
    });
  }

  it('hands off the first real navigation of a pending tab', async () => {
    const context = setup();
    await openBlank(context);

    const outcome = await context.controller.onBeforeNavigate({
      tabId: NEW_TAB,
      frameId: 0,
      url: 'https://example.com/late',
    });

    expect(outcome).toEqual({ kind: 'handed-off', tabClosed: true });
    expect(context.opener.calls).toEqual([{ url: 'https://example.com/late', debug: false }]);
    expect(context.pending.size).toBe(0);
  });

  it('keeps waiting while the pending tab navigates to about:blank', async () => {
    const context = setup();
    await openBlank(context);

    const outcome = await context.controller.onBeforeNavigate({
      tabId: NEW_TAB,
      frameId: 0,
      url: 'about:blank',
    });

    expect(outcome).toEqual({ kind: 'pending' });
    expect(context.pending.size).toBe(1);
  });

  it('ignores subframe navigations', async () => {
    const context = setup();
    await openBlank(context);

    const outcome = await context.controller.onBeforeNavigate({
      tabId: NEW_TAB,
      frameId: 3,
      url: 'https://ads.example/',
    });

    expect(outcome).toEqual({ kind: 'ignored', reason: 'not-main-frame' });
    expect(context.pending.size).toBe(1);
  });

  it('ignores navigations of tabs that are not pending', async () => {
    const { controller } = setup();

    const outcome = await controller.onBeforeNavigate({
      tabId: NEW_TAB,
      frameId: 0,
      url: 'https://example.com/',
    });

    expect(outcome).toEqual({ kind: 'ignored', reason: 'not-pending' });
  });

  it('ignores a pending tab after the timeout', async () => {
    const context = setup();
    await openBlank(context);
    context.scheduler.advance(10_000);

    const outcome = await context.controller.onBeforeNavigate({
      tabId: NEW_TAB,
      frameId: 0,
      url: 'https://example.com/',
    });

    expect(outcome).toEqual({ kind: 'ignored', reason: 'not-pending' });
  });
});
