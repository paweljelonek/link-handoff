import { createDefaultConfig, createTeamsSource } from '@link-handoff/core';
import { describe, expect, it } from 'vitest';
import { CachedConfigProvider, ConfigStore } from '../../src/storage/configStore.ts';
import { META_KEY, toSyncItems } from '../../src/storage/syncLayout.ts';
import { MemoryArea } from './memoryArea.ts';

const outlook = {
  id: 'outlook',
  name: 'Outlook',
  enabled: true,
  builtIn: false,
  matchHosts: ['outlook.office.com'],
  internalHosts: [],
};

describe('ConfigStore', () => {
  it('returns the defaults when nothing is stored', async () => {
    const store = new ConfigStore(new MemoryArea());
    expect(await store.load()).toEqual({ config: createDefaultConfig(), problem: null });
  });

  it('saves and loads a configuration', async () => {
    const store = new ConfigStore(new MemoryArea());
    const config = {
      ...createDefaultConfig(),
      enabled: false,
      sources: [createTeamsSource(), outlook],
    };

    expect(await store.save(config)).toEqual({ ok: true, value: undefined });
    expect(await store.load()).toEqual({ config, problem: null });
  });

  it('removes items of deleted sources', async () => {
    const area = new MemoryArea();
    const store = new ConfigStore(area);
    await store.save({ ...createDefaultConfig(), sources: [createTeamsSource(), outlook] });

    await store.save(createDefaultConfig());

    expect(Object.keys(area.items)).not.toContain('source:outlook');
  });

  it('reports unusable stored data and falls back to the defaults without overwriting', async () => {
    const area = new MemoryArea();
    area.items = { ...toSyncItems(createDefaultConfig()), [META_KEY]: { schemaVersion: 99 } };
    const before = structuredClone(area.items);

    const loaded = await new ConfigStore(area).load();

    expect(loaded.config).toEqual(createDefaultConfig());
    expect(loaded.problem?.code).toBe('NEWER_VERSION');
    expect(area.items).toEqual(before);
  });

  it('refuses to save an invalid configuration', async () => {
    const area = new MemoryArea();
    const result = await new ConfigStore(area).save({
      ...createDefaultConfig(),
      globalExceptions: ['https://bad'],
    });
    expect(result.ok ? null : result.error.code).toBe('INVALID_CONFIG');
    expect(area.writes).toBe(0);
  });

  it('refuses to save a source over the sync item quota', async () => {
    const hosts = Array.from(
      { length: 200 },
      (_, index) => `very-long-host-name-${String(index)}.departments.example.com`,
    );
    const result = await new ConfigStore(new MemoryArea()).save({
      ...createDefaultConfig(),
      sources: [{ ...outlook, internalHosts: hosts }],
    });
    expect(result.ok ? null : result.error).toEqual(
      expect.objectContaining({ code: 'ITEM_TOO_LARGE', key: 'source:outlook' }),
    );
  });

  it('reports storage failures', async () => {
    const area = new MemoryArea();
    area.failWith = new Error('QUOTA_BYTES_PER_ITEM quota exceeded');
    expect(await new ConfigStore(area).save(createDefaultConfig())).toEqual({
      ok: false,
      error: { code: 'STORAGE_FAILED', message: 'QUOTA_BYTES_PER_ITEM quota exceeded' },
    });
  });

  it('reports storage failures that are not errors', async () => {
    const area = new MemoryArea();
    area.getAll = () => Promise.reject(new Error('offline'));
    const result = await new ConfigStore(area).save(createDefaultConfig());
    expect(result.ok ? null : result.error.code).toBe('STORAGE_FAILED');

    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- non-Error rejection on purpose
    area.getAll = () => Promise.reject('plain');
    const plain = await new ConfigStore(area).save(createDefaultConfig());
    expect(plain).toEqual({ ok: false, error: { code: 'STORAGE_FAILED', message: 'plain' } });
  });
});

describe('CachedConfigProvider', () => {
  it('compiles once and reloads after invalidation', async () => {
    const area = new MemoryArea();
    const store = new ConfigStore(area);
    const provider = new CachedConfigProvider(store);

    expect((await provider.current()).enabled).toBe(true);
    await store.save({ ...createDefaultConfig(), enabled: false });
    expect((await provider.current()).enabled).toBe(true);

    provider.invalidate();
    expect((await provider.current()).enabled).toBe(false);
  });
});
