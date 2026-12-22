import {
  compileConfig,
  createDefaultConfig,
  err,
  migrateConfig,
  ok,
  validateConfig,
  type CompiledConfig,
  type Config,
  type ConfigIssue,
  type MigrationError,
  type Result,
} from '@link-handoff/core';
import type { CompiledConfigProvider } from '../background/ports.ts';
import type { KeyValueArea } from './keyValueArea.ts';
import {
  checkSyncQuota,
  fromSyncItems,
  staleSourceKeys,
  toSyncItems,
  type QuotaError,
} from './syncLayout.ts';

export interface LoadedConfig {
  readonly config: Config;
  /** Why stored data could not be used; the defaults are returned instead. */
  readonly problem: MigrationError | null;
}

export type SaveError =
  | { readonly code: 'INVALID_CONFIG'; readonly issues: readonly ConfigIssue[] }
  | QuotaError
  | { readonly code: 'STORAGE_FAILED'; readonly message: string };

/** Reads and writes the configuration in a synced storage area. */
export class ConfigStore {
  readonly #area: KeyValueArea;

  constructor(area: KeyValueArea) {
    this.#area = area;
  }

  /**
   * Loads the stored configuration. Unusable data is reported, not
   * overwritten: the defaults apply until the user saves again.
   */
  async load(): Promise<LoadedConfig> {
    const raw = fromSyncItems(await this.#area.getAll());
    if (raw === null) {
      return { config: createDefaultConfig(), problem: null };
    }
    const migrated = migrateConfig(raw);
    return migrated.ok
      ? { config: migrated.value.config, problem: null }
      : { config: createDefaultConfig(), problem: migrated.error };
  }

  async save(config: Config): Promise<Result<void, SaveError>> {
    const validated = validateConfig(config);
    if (!validated.ok) {
      return err({ code: 'INVALID_CONFIG', issues: validated.error });
    }
    const items = toSyncItems(validated.value);
    const quota = checkSyncQuota(items);
    if (!quota.ok) {
      return quota;
    }
    try {
      const stale = staleSourceKeys(await this.#area.getAll(), items);
      await this.#area.set(items);
      if (stale.length > 0) {
        await this.#area.remove(stale);
      }
    } catch (error: unknown) {
      return err({
        code: 'STORAGE_FAILED',
        message: error instanceof Error ? error.message : String(error),
      });
    }
    return ok(undefined);
  }
}

/** Keeps the compiled configuration in memory until storage reports a change. */
export class CachedConfigProvider implements CompiledConfigProvider {
  readonly #store: ConfigStore;
  #cached: Promise<CompiledConfig> | null = null;

  constructor(store: ConfigStore) {
    this.#store = store;
  }

  current(): Promise<CompiledConfig> {
    this.#cached ??= this.#store.load().then(({ config }) => compileConfig(config));
    return this.#cached;
  }

  invalidate(): void {
    this.#cached = null;
  }
}
