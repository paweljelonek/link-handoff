import { isRecord, type UnknownRecord } from '../guards.ts';
import { err, ok, type Result } from '../result.ts';
import { CONFIG_SCHEMA_VERSION, type Config } from './schema.ts';
import { validateConfig, type ConfigIssue } from './validate.ts';

/** Upgrades stored configuration by exactly one schema version. */
export type Migration = (config: UnknownRecord) => UnknownRecord;

/** Migrations keyed by the schema version they upgrade from. */
export type MigrationTable = ReadonlyMap<number, Migration>;

/**
 * Registered migrations. Version 1 is the first released format, so the table
 * is empty; a change to `Config` adds `[1, migrateV1ToV2]` here.
 */
export const MIGRATIONS: MigrationTable = new Map();

export type MigrationErrorCode =
  | 'NOT_AN_OBJECT'
  | 'MISSING_VERSION'
  | 'NEWER_VERSION'
  | 'NO_MIGRATION'
  | 'MIGRATION_FAILED'
  | 'INVALID_CONFIG';

export interface MigrationError {
  readonly code: MigrationErrorCode;
  readonly message: string;
  readonly issues: readonly ConfigIssue[];
}

export interface MigratedConfig {
  readonly config: Config;
  /** The version the stored data had, when it was older than the current one. */
  readonly migratedFrom: number | null;
}

function failure(
  code: MigrationErrorCode,
  message: string,
  issues: readonly ConfigIssue[] = [],
): Result<never, MigrationError> {
  return err({ code, message, issues });
}

function readVersion(value: UnknownRecord): number | null {
  const version = value['schemaVersion'];
  return Number.isSafeInteger(version) && typeof version === 'number' ? version : null;
}

/**
 * Applies migrations one version at a time until `targetVersion` is reached.
 * Each migration must produce data stamped with the next version.
 */
export function upgradeRaw(
  raw: unknown,
  migrations: MigrationTable,
  targetVersion: number,
): Result<UnknownRecord, MigrationError> {
  if (!isRecord(raw)) {
    return failure('NOT_AN_OBJECT', 'Stored configuration is not an object');
  }
  const storedVersion = readVersion(raw);
  if (storedVersion === null) {
    return failure('MISSING_VERSION', 'Stored configuration has no schema version');
  }
  if (storedVersion > targetVersion) {
    return failure(
      'NEWER_VERSION',
      `Stored configuration version ${String(storedVersion)} is newer than supported version ${String(targetVersion)}`,
    );
  }

  let version: number = storedVersion;

  let current: UnknownRecord = raw;
  while (version < targetVersion) {
    const migration = migrations.get(version);
    if (migration === undefined) {
      return failure('NO_MIGRATION', `No migration from version ${String(version)}`);
    }
    let next: UnknownRecord;
    try {
      next = migration(current);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : String(error);
      return failure(
        'MIGRATION_FAILED',
        `Migration from version ${String(version)} failed: ${reason}`,
      );
    }
    const nextVersion = version + 1;
    if (readVersion(next) !== nextVersion) {
      return failure(
        'MIGRATION_FAILED',
        `Migration from version ${String(version)} did not produce version ${String(nextVersion)}`,
      );
    }
    current = next;
    version = nextVersion;
  }
  return ok(current);
}

/** Brings stored configuration of any supported version to the current schema and validates it. */
export function migrateConfig(
  raw: unknown,
  migrations: MigrationTable = MIGRATIONS,
): Result<MigratedConfig, MigrationError> {
  const upgraded = upgradeRaw(raw, migrations, CONFIG_SCHEMA_VERSION);
  if (!upgraded.ok) {
    return upgraded;
  }
  const validated = validateConfig(upgraded.value);
  if (!validated.ok) {
    return failure('INVALID_CONFIG', 'Stored configuration is invalid', validated.error);
  }
  const storedVersion = isRecord(raw) ? readVersion(raw) : null;
  return ok({
    config: validated.value,
    migratedFrom: storedVersion === CONFIG_SCHEMA_VERSION ? null : storedVersion,
  });
}
