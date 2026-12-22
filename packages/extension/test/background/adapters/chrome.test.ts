import { describe, expect, it, vi } from 'vitest';
import {
  chromeActionPort,
  chromeFrameLookup,
  chromeNativeSend,
  chromeStorageArea,
  chromeTabCloser,
  timeoutScheduler,
} from '../../../src/background/adapters/chrome.ts';

const noTab = new Error('No tab with id: 5.');

describe('chromeFrameLookup', () => {
  it('returns the main frame URL', async () => {
    const getFrame = vi.fn().mockResolvedValue({ url: 'https://teams.microsoft.com/' });
    const lookup = chromeFrameLookup({ getFrame });

    expect(await lookup.mainFrameUrl(5)).toBe('https://teams.microsoft.com/');
    expect(getFrame).toHaveBeenCalledWith({ tabId: 5, frameId: 0 });
  });

  it('returns null for unknown frames and closed tabs', async () => {
    expect(
      await chromeFrameLookup({ getFrame: vi.fn().mockResolvedValue(null) }).mainFrameUrl(5),
    ).toBeNull();
    expect(
      await chromeFrameLookup({ getFrame: vi.fn().mockRejectedValue(noTab) }).mainFrameUrl(5),
    ).toBeNull();
  });

  it('rethrows unexpected errors', async () => {
    const getFrame = vi.fn().mockRejectedValue(new Error('boom'));
    await expect(chromeFrameLookup({ getFrame }).mainFrameUrl(5)).rejects.toThrow('boom');
  });
});

describe('chromeTabCloser', () => {
  it('closes a tab', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    expect(await chromeTabCloser({ remove }).closeTab(5)).toBe(true);
    expect(remove).toHaveBeenCalledWith(5);
  });

  it('reports a tab that is already gone', async () => {
    expect(await chromeTabCloser({ remove: vi.fn().mockRejectedValue(noTab) }).closeTab(5)).toBe(
      false,
    );
  });

  it('rethrows unexpected errors', async () => {
    const remove = vi.fn().mockRejectedValue(new Error('Tabs cannot be edited right now'));
    await expect(chromeTabCloser({ remove }).closeTab(5)).rejects.toThrow('cannot be edited');
  });
});

describe('chromeStorageArea', () => {
  it('delegates to the storage area', async () => {
    const area = {
      get: vi.fn().mockResolvedValue({ a: 1 }),
      set: vi.fn().mockResolvedValue(undefined),
      remove: vi.fn().mockResolvedValue(undefined),
    };
    const storage = chromeStorageArea(area as unknown as chrome.storage.StorageArea);

    expect(await storage.getAll()).toEqual({ a: 1 });
    await storage.set({ b: 2 });
    await storage.remove(['c']);

    expect(area.get).toHaveBeenCalledWith(null);
    expect(area.set).toHaveBeenCalledWith({ b: 2 });
    expect(area.remove).toHaveBeenCalledWith(['c']);
  });
});

describe('chromeNativeSend', () => {
  it('sends to the Link Handoff native host', async () => {
    const sendNativeMessage = vi.fn().mockResolvedValue({ ok: true });
    const message = { v: 1, id: 'x', type: 'ping' } as const;

    expect(await chromeNativeSend({ sendNativeMessage })(message)).toEqual({ ok: true });
    expect(sendNativeMessage).toHaveBeenCalledWith('dev.jazzcat.link_handoff', message);
  });
});

describe('timeoutScheduler', () => {
  it('runs and cancels callbacks', () => {
    vi.useFakeTimers();
    try {
      const first = vi.fn();
      const second = vi.fn();
      timeoutScheduler(first, 10);
      const cancel = timeoutScheduler(second, 10);
      cancel();
      vi.advanceTimersByTime(10);
      expect(first).toHaveBeenCalledOnce();
      expect(second).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('chromeActionPort', () => {
  it('sets icon, badge and title', async () => {
    const action = {
      setIcon: vi.fn().mockResolvedValue(undefined),
      setBadgeText: vi.fn().mockResolvedValue(undefined),
      setBadgeBackgroundColor: vi.fn().mockResolvedValue(undefined),
      setTitle: vi.fn().mockResolvedValue(undefined),
    };

    await chromeActionPort(action).apply({
      icon: 'off',
      badgeText: 'OFF',
      badgeColor: '#6b7280',
      title: 'off',
    });

    expect(action.setIcon).toHaveBeenCalledWith({
      path: { '16': 'icons/icon-off-16.png', '32': 'icons/icon-off-32.png' },
    });
    expect(action.setBadgeText).toHaveBeenCalledWith({ text: 'OFF' });
    expect(action.setBadgeBackgroundColor).toHaveBeenCalledWith({ color: '#6b7280' });
    expect(action.setTitle).toHaveBeenCalledWith({ title: 'off' });
  });
});
