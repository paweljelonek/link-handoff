import { createDefaultConfig } from '@link-handoff/core';
import { describe, expect, it } from 'vitest';
import {
  ActionController,
  actionAppearance,
  type ActionAppearance,
  type ActionPort,
} from '../../src/background/action.ts';
import { ConfigStore } from '../../src/storage/configStore.ts';
import type { HostStatus } from '../../src/storage/hostStatus.ts';
import { MemoryArea } from '../storage/memoryArea.ts';

const missing: HostStatus = {
  state: 'error',
  error: { origin: 'client', code: 'HOST_NOT_FOUND', message: 'not found' },
  at: 1,
};

describe('actionAppearance', () => {
  it('shows OFF with the grey icon when disabled, whatever the host status', () => {
    expect(actionAppearance(false, missing)).toEqual({
      icon: 'off',
      badgeText: 'OFF',
      badgeColor: '#6b7280',
      title: 'Link Handoff is off. Click to turn it on.',
    });
  });

  it('shows no badge when on and the host works or is untested', () => {
    for (const status of [{ state: 'ok', at: 1 }, { state: 'unknown' }] as const) {
      expect(actionAppearance(true, status)).toEqual({
        icon: 'on',
        badgeText: '',
        badgeColor: '#2563eb',
        title: 'Link Handoff is on. Click to turn it off.',
      });
    }
  });

  it('shows ! with setup advice when the host is not installed', () => {
    expect(actionAppearance(true, missing)).toEqual({
      icon: 'on',
      badgeText: '!',
      badgeColor: '#b91c1c',
      title:
        'Link Handoff: native host not installed. Links open in this browser. ' +
        'Open Options for setup instructions. Click to turn off.',
    });
  });

  it('names other host problems', () => {
    const timeout: HostStatus = {
      state: 'error',
      error: { origin: 'client', code: 'HOST_TIMEOUT', message: 'slow' },
      at: 1,
    };
    expect(actionAppearance(true, timeout).title).toContain('native host problem (HOST_TIMEOUT)');
  });
});

class RecordingPort implements ActionPort {
  readonly applied: ActionAppearance[] = [];

  apply(appearance: ActionAppearance): Promise<void> {
    this.applied.push(appearance);
    return Promise.resolve();
  }
}

describe('ActionController', () => {
  function setup(status: HostStatus = { state: 'unknown' }) {
    const store = new ConfigStore(new MemoryArea());
    const port = new RecordingPort();
    const controller = new ActionController(store, () => Promise.resolve(status), port);
    return { store, port, controller };
  }

  it('toggles the global switch', async () => {
    const { store, controller } = setup();

    expect(await controller.toggle()).toEqual({ ok: true, value: undefined });
    expect((await store.load()).config.enabled).toBe(false);
    await controller.toggle();
    expect((await store.load()).config).toEqual(createDefaultConfig());
  });

  it('applies the appearance for the stored state', async () => {
    const { store, port, controller } = setup(missing);

    await controller.refresh();
    await store.save({ ...createDefaultConfig(), enabled: false });
    await controller.refresh();

    expect(port.applied.map((appearance) => appearance.badgeText)).toEqual(['!', 'OFF']);
  });
});
