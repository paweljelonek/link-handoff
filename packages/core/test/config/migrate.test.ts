import { describe, expect, it } from 'vitest';
import { createDefaultConfig } from '../../src/config/defaults.ts';
import {
  MIGRATIONS,
  migrateConfig,
  upgradeRaw,
  type Migration,
  type MigrationTable,
} from '../../src/config/migrate.ts';

const renameToV2: Migration = ({ title, ...rest }) => ({ ...rest, schemaVersion: 2, name: title });
const addFlagToV3: Migration = (config) => ({ ...config, schemaVersion: 3, flag: false });
const chain: MigrationTable = new Map([
  [1, renameToV2],
  [2, addFlagToV3],
]);

function codeOf(result: { ok: boolean; error?: { code: string } }): string {
  return result.ok ? 'OK' : (result.error?.code ?? '');
}

describe('upgradeRaw', () => {
  it('applies migrations one version at a time', () => {
    expect(upgradeRaw({ schemaVersion: 1, title: 'a' }, chain, 3)).toEqual({
      ok: true,
      value: { schemaVersion: 3, name: 'a', flag: false },
    });
  });

  it('starts from the stored version', () => {
    expect(upgradeRaw({ schemaVersion: 2, name: 'a' }, chain, 3)).toEqual({
      ok: true,
      value: { schemaVersion: 3, name: 'a', flag: false },
    });
  });

  it('returns current data unchanged', () => {
    const raw = { schemaVersion: 3 };
    expect(upgradeRaw(raw, chain, 3)).toEqual({ ok: true, value: raw });
  });

  it.each([
    [null, 'NOT_AN_OBJECT'],
    [[], 'NOT_AN_OBJECT'],
    [{}, 'MISSING_VERSION'],
    [{ schemaVersion: '1' }, 'MISSING_VERSION'],
    [{ schemaVersion: 1.5 }, 'MISSING_VERSION'],
    [{ schemaVersion: 4 }, 'NEWER_VERSION'],
    [{ schemaVersion: 0 }, 'NO_MIGRATION'],
  ])('rejects %j with %s', (raw, code) => {
    expect(codeOf(upgradeRaw(raw, chain, 3))).toBe(code);
  });

  it('reports a migration that throws', () => {
    const failing: MigrationTable = new Map([
      [
        1,
        () => {
          throw new Error('broken data');
        },
      ],
    ]);
    expect(upgradeRaw({ schemaVersion: 1 }, failing, 2)).toEqual({
      ok: false,
      error: {
        code: 'MIGRATION_FAILED',
        message: 'Migration from version 1 failed: broken data',
        issues: [],
      },
    });
  });

  it('reports a migration that throws a non-error value', () => {
    const failing: MigrationTable = new Map([
      [
        1,
        () => {
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- testing defensive handling
          throw 'plain text';
        },
      ],
    ]);
    const result = upgradeRaw({ schemaVersion: 1 }, failing, 2);
    expect(!result.ok && result.error.message).toBe('Migration from version 1 failed: plain text');
  });

  it('reports a migration that does not stamp the next version', () => {
    const wrong: MigrationTable = new Map([[1, (config) => ({ ...config })]]);
    expect(codeOf(upgradeRaw({ schemaVersion: 1 }, wrong, 2))).toBe('MIGRATION_FAILED');
  });
});

describe('migrateConfig', () => {
  it('has no migrations for the first schema version', () => {
    expect(MIGRATIONS.size).toBe(0);
  });

  it('accepts current configuration without migrating it', () => {
    const config = createDefaultConfig();
    expect(migrateConfig(config)).toEqual({ ok: true, value: { config, migratedFrom: null } });
  });

  it('migrates older configuration and reports the stored version', () => {
    const withoutEnabled = Object.fromEntries(
      Object.entries(createDefaultConfig()).filter(([key]) => key !== 'enabled'),
    );
    const legacy = { ...withoutEnabled, schemaVersion: 0, active: true };
    const table: MigrationTable = new Map([
      [0, ({ active, ...rest }) => ({ ...rest, schemaVersion: 1, enabled: active })],
    ]);
    expect(migrateConfig(legacy, table)).toEqual({
      ok: true,
      value: { config: createDefaultConfig(), migratedFrom: 0 },
    });
  });

  it('reports invalid configuration with its issues', () => {
    const result = migrateConfig({ ...createDefaultConfig(), enabled: 'yes' });
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'INVALID_CONFIG',
        message: 'Stored configuration is invalid',
        issues: [expect.objectContaining({ path: 'enabled', code: 'WRONG_TYPE' })],
      },
    });
  });

  it('passes upgrade errors through', () => {
    expect(codeOf(migrateConfig({ schemaVersion: 99 }))).toBe('NEWER_VERSION');
  });
});
