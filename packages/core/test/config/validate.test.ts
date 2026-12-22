import { describe, expect, it } from 'vitest';
import { createDefaultConfig, createTeamsSource } from '../../src/config/defaults.ts';
import {
  MAX_PATTERNS_PER_LIST,
  MAX_SOURCE_NAME_LENGTH,
  MAX_SOURCES,
  validateConfig,
  validateSource,
  type ConfigIssue,
} from '../../src/config/validate.ts';

const outlook = {
  id: 'outlook',
  name: 'Outlook on the web',
  enabled: true,
  builtIn: false,
  matchHosts: ['outlook.office.com'],
  internalHosts: ['outlook.office.com', '*.office.com'],
};

function issuesOf(value: unknown): readonly ConfigIssue[] {
  const result = validateConfig(value);
  return result.ok ? [] : result.error;
}

function withChanges(changes: Record<string, unknown>): Record<string, unknown> {
  return { ...createDefaultConfig(), ...changes };
}

describe('validateConfig', () => {
  it('accepts a configuration with additional sources and exceptions', () => {
    const config = withChanges({
      sources: [createTeamsSource(), outlook],
      globalExceptions: ['intranet.example.com', '*.corp.example'],
      fileLinks: 'stay-in-browser',
      debugLogging: true,
    });
    expect(validateConfig(config)).toEqual({ ok: true, value: config });
  });

  it('drops unknown fields and trims patterns and names', () => {
    const result = validateConfig(
      withChanges({
        extra: 1,
        globalExceptions: ['  example.com '],
        sources: [{ ...outlook, name: ' Outlook ', unknown: true }],
      }),
    );
    expect(result.ok && result.value).toEqual(
      withChanges({
        globalExceptions: ['example.com'],
        sources: [{ ...outlook, name: 'Outlook' }],
      }),
    );
  });

  it.each([null, 'config', 42, []])('rejects %j as not an object', (value) => {
    expect(issuesOf(value)).toEqual([
      { path: '', code: 'WRONG_TYPE', message: 'Expected a configuration object' },
    ]);
  });

  it('rejects another schema version', () => {
    expect(issuesOf(withChanges({ schemaVersion: 2 }))).toEqual([
      expect.objectContaining({ path: 'schemaVersion', code: 'INVALID_VALUE' }),
    ]);
  });

  it('reports wrong field types with their paths', () => {
    const issues = issuesOf(
      withChanges({
        enabled: 'yes',
        debugLogging: 1,
        fileLinks: 'sometimes',
        globalExceptions: 'example.com',
        sources: [
          { ...outlook, enabled: null, builtIn: 'no', matchHosts: [42], internalHosts: {} },
        ],
      }),
    );
    expect(issues.map(({ path, code }) => `${path}:${code}`).sort()).toEqual(
      [
        'debugLogging:WRONG_TYPE',
        'enabled:WRONG_TYPE',
        'fileLinks:INVALID_VALUE',
        'globalExceptions:WRONG_TYPE',
        'sources[0].builtIn:WRONG_TYPE',
        'sources[0].enabled:WRONG_TYPE',
        'sources[0].internalHosts:WRONG_TYPE',
        'sources[0].matchHosts[0]:WRONG_TYPE',
      ].sort(),
    );
  });

  it('reports invalid host patterns', () => {
    expect(
      issuesOf(withChanges({ globalExceptions: ['ok.example', 'https://bad.example'] })),
    ).toEqual([
      {
        path: 'globalExceptions[1]',
        code: 'INVALID_HOST_PATTERN',
        message: 'Invalid host pattern (INVALID_CHARACTERS)',
      },
    ]);
  });

  it('reports sources that are not objects', () => {
    expect(issuesOf(withChanges({ sources: ['teams'] }))).toEqual([
      { path: 'sources[0]', code: 'WRONG_TYPE', message: 'Expected a source' },
    ]);
  });

  it('reports duplicate source ids', () => {
    expect(issuesOf(withChanges({ sources: [outlook, outlook] }))).toEqual([
      expect.objectContaining({ path: 'sources[1].id', code: 'DUPLICATE_SOURCE_ID' }),
    ]);
  });

  it('enforces list limits', () => {
    const sources = Array.from({ length: MAX_SOURCES + 1 }, (_, index) => ({
      ...outlook,
      id: `source-${String(index)}`,
    }));
    const patterns = Array.from({ length: MAX_PATTERNS_PER_LIST + 1 }, () => 'example.com');
    const codes = issuesOf(withChanges({ sources, globalExceptions: patterns })).map(
      ({ path, code }) => `${path}:${code}`,
    );
    expect(codes).toEqual(['sources:TOO_MANY_ITEMS', 'globalExceptions:TOO_MANY_ITEMS']);
  });
});

describe('validateSource', () => {
  it('accepts a valid source', () => {
    expect(validateSource(outlook)).toEqual({ ok: true, value: outlook });
  });

  it.each([
    [{ ...outlook, id: 'Outlook' }, 'source.id:INVALID_VALUE'],
    [{ ...outlook, id: '-outlook' }, 'source.id:INVALID_VALUE'],
    [{ ...outlook, id: 7 }, 'source.id:WRONG_TYPE,source.id:INVALID_VALUE'],
    [{ ...outlook, name: '   ' }, 'source.name:INVALID_VALUE'],
    [{ ...outlook, name: 'x'.repeat(MAX_SOURCE_NAME_LENGTH + 1) }, 'source.name:TOO_LONG'],
    [{ ...outlook, matchHosts: [] }, 'source.matchHosts:INVALID_VALUE'],
    ['outlook', 'source:WRONG_TYPE'],
  ])('rejects %j', (value, expected) => {
    const result = validateSource(value);
    expect(result.ok ? '' : result.error.map(({ path, code }) => `${path}:${code}`).join(',')).toBe(
      expected,
    );
  });
});
