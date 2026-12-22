import { isRecord, err, ok, type Config, type Result, type SourceRule } from '@link-handoff/core';

/**
 * `chrome.storage.sync` limits a single item to 8 KiB and all items to
 * 100 KiB, so the configuration is split: one item for general settings,
 * one per source and one for the global exceptions.
 */
export const META_KEY = 'meta';
export const EXCEPTIONS_KEY = 'exceptions';
export const SOURCE_KEY_PREFIX = 'source:';

const KIBIBYTE = 1024;
const ITEM_BUDGET_KIBIBYTES = 7;
const TOTAL_BUDGET_KIBIBYTES = 96;
/** Per-item budget, below the 8 KiB browser quota to leave a margin. */
export const SYNC_ITEM_BUDGET_BYTES = ITEM_BUDGET_KIBIBYTES * KIBIBYTE;
/** Total budget, below the 100 KiB browser quota. */
export const SYNC_TOTAL_BUDGET_BYTES = TOTAL_BUDGET_KIBIBYTES * KIBIBYTE;

interface SyncMeta {
  readonly schemaVersion: number;
  readonly enabled: boolean;
  readonly fileLinks: string;
  readonly debugLogging: boolean;
  /** Source ids in configuration order. */
  readonly sourceOrder: readonly string[];
}

export function sourceKey(id: string): string {
  return `${SOURCE_KEY_PREFIX}${id}`;
}

export function toSyncItems(config: Config): Record<string, unknown> {
  const meta: SyncMeta = {
    schemaVersion: config.schemaVersion,
    enabled: config.enabled,
    fileLinks: config.fileLinks,
    debugLogging: config.debugLogging,
    sourceOrder: config.sources.map((source) => source.id),
  };
  const items: Record<string, unknown> = {
    [META_KEY]: meta,
    [EXCEPTIONS_KEY]: config.globalExceptions,
  };
  for (const source of config.sources) {
    items[sourceKey(source.id)] = source satisfies SourceRule;
  }
  return items;
}

/**
 * Reassembles stored items into the raw configuration shape for migration
 * and validation. Returns `null` when nothing has been stored yet.
 */
export function fromSyncItems(items: Readonly<Record<string, unknown>>): unknown {
  const meta = items[META_KEY];
  if (meta === undefined) {
    return null;
  }
  if (!isRecord(meta)) {
    return meta;
  }
  const { sourceOrder, ...general } = meta;
  const sources = Array.isArray(sourceOrder)
    ? sourceOrder.map((id: unknown) => (typeof id === 'string' ? items[sourceKey(id)] : id))
    : sourceOrder;
  return { ...general, sources, globalExceptions: items[EXCEPTIONS_KEY] };
}

/** Stored keys that belong to sources no longer in the configuration. */
export function staleSourceKeys(
  stored: Readonly<Record<string, unknown>>,
  next: Readonly<Record<string, unknown>>,
): string[] {
  return Object.keys(stored).filter((key) => key.startsWith(SOURCE_KEY_PREFIX) && !(key in next));
}

export type QuotaError =
  | { readonly code: 'ITEM_TOO_LARGE'; readonly key: string; readonly bytes: number }
  | { readonly code: 'TOTAL_TOO_LARGE'; readonly bytes: number };

const encoder = new TextEncoder();

/** Size of an item as the browser counts it: key plus JSON value, in UTF-8 bytes. */
export function itemBytes(key: string, value: unknown): number {
  return encoder.encode(key + JSON.stringify(value)).length;
}

export function checkSyncQuota(items: Readonly<Record<string, unknown>>): Result<void, QuotaError> {
  let total = 0;
  for (const [key, value] of Object.entries(items)) {
    const bytes = itemBytes(key, value);
    if (bytes > SYNC_ITEM_BUDGET_BYTES) {
      return err({ code: 'ITEM_TOO_LARGE', key, bytes });
    }
    total += bytes;
  }
  return total > SYNC_TOTAL_BUDGET_BYTES
    ? err({ code: 'TOTAL_TOO_LARGE', bytes: total })
    : ok(undefined);
}
