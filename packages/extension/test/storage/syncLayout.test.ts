import { createDefaultConfig, createTeamsSource, migrateConfig } from '@link-handoff/core';
import { describe, expect, it } from 'vitest';
import {
  EXCEPTIONS_KEY,
  META_KEY,
  SYNC_ITEM_BUDGET_BYTES,
  checkSyncQuota,
  fromSyncItems,
  itemBytes,
  staleSourceKeys,
  toSyncItems,
} from '../../src/storage/syncLayout.ts';

const outlook = {
  id: 'outlook',
  name: 'Outlook',
  enabled: true,
  builtIn: false,
  matchHosts: ['outlook.office.com'],
  internalHosts: [],
};

describe('sync layout', () => {
  it('splits the configuration into meta, exceptions and one item per source', () => {
    const config = {
      ...createDefaultConfig(),
      sources: [createTeamsSource(), outlook],
      globalExceptions: ['example.com'],
    };
    const items = toSyncItems(config);

    expect(Object.keys(items).sort()).toEqual([
      EXCEPTIONS_KEY,
      META_KEY,
      'source:outlook',
      'source:teams',
    ]);
    expect(items[META_KEY]).toEqual({
      schemaVersion: 1,
      enabled: true,
      fileLinks: 'default-browser',
      debugLogging: false,
      sourceOrder: ['teams', 'outlook'],
    });
  });

  it('round-trips through storage items', () => {
    const config = { ...createDefaultConfig(), sources: [outlook, createTeamsSource()] };
    const raw = fromSyncItems(toSyncItems(config));
    expect(migrateConfig(raw)).toEqual({ ok: true, value: { config, migratedFrom: null } });
  });

  it('reports nothing stored when meta is missing', () => {
    expect(fromSyncItems({})).toBeNull();
  });

  it('passes malformed meta and source lists through for validation to reject', () => {
    expect(fromSyncItems({ [META_KEY]: 'broken' })).toBe('broken');
    expect(fromSyncItems({ [META_KEY]: { sourceOrder: 'x' } })).toEqual({
      sources: 'x',
      globalExceptions: undefined,
    });
    expect(fromSyncItems({ [META_KEY]: { sourceOrder: [1, 'missing'] } })).toEqual({
      sources: [1, undefined],
      globalExceptions: undefined,
    });
  });

  it('finds source items that are no longer configured', () => {
    const stored = { [META_KEY]: {}, 'source:a': {}, 'source:b': {} };
    expect(staleSourceKeys(stored, { [META_KEY]: {}, 'source:a': {} })).toEqual(['source:b']);
  });
});

describe('sync quota', () => {
  it('counts key and JSON value in UTF-8 bytes', () => {
    expect(itemBytes('k', 'ä')).toBe(1 + 4);
  });

  it('accepts the default configuration', () => {
    expect(checkSyncQuota(toSyncItems(createDefaultConfig()))).toEqual({
      ok: true,
      value: undefined,
    });
  });

  it('rejects an item over the per-item budget', () => {
    const result = checkSyncQuota({ big: 'x'.repeat(SYNC_ITEM_BUDGET_BYTES) });
    expect(result.ok ? null : result.error.code).toBe('ITEM_TOO_LARGE');
  });

  it('rejects items over the total budget', () => {
    const items = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [`k${String(index)}`, 'x'.repeat(6000)]),
    );
    const result = checkSyncQuota(items);
    expect(result.ok ? null : result.error.code).toBe('TOTAL_TOO_LARGE');
  });
});
