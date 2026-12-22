import { isRecord, type UnknownRecord } from '../guards.ts';
import { parseHostPattern } from '../hostPattern.ts';
import { err, ok, type Result } from '../result.ts';
import {
  CONFIG_SCHEMA_VERSION,
  FILE_LINK_BEHAVIORS,
  type Config,
  type FileLinkBehavior,
  type SourceRule,
} from './schema.ts';

export const MAX_SOURCES = 50;
export const MAX_PATTERNS_PER_LIST = 200;
export const MAX_SOURCE_NAME_LENGTH = 100;
export const SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

export type ConfigIssueCode =
  | 'WRONG_TYPE'
  | 'INVALID_VALUE'
  | 'INVALID_HOST_PATTERN'
  | 'DUPLICATE_SOURCE_ID'
  | 'TOO_MANY_ITEMS'
  | 'TOO_LONG';

export interface ConfigIssue {
  /** Location of the problem, for example `sources[0].matchHosts[2]`. */
  readonly path: string;
  readonly code: ConfigIssueCode;
  readonly message: string;
}

/** Collects issues while reading an untrusted value field by field. */
class Reader {
  readonly issues: ConfigIssue[] = [];

  report(path: string, code: ConfigIssueCode, message: string): void {
    this.issues.push({ path, code, message });
  }

  boolean(record: UnknownRecord, key: string, path: string): boolean {
    const value = record[key];
    if (typeof value === 'boolean') {
      return value;
    }
    this.report(path, 'WRONG_TYPE', 'Expected true or false');
    return false;
  }

  string(record: UnknownRecord, key: string, path: string): string {
    const value = record[key];
    if (typeof value === 'string') {
      return value;
    }
    this.report(path, 'WRONG_TYPE', 'Expected text');
    return '';
  }

  array(record: UnknownRecord, key: string, path: string, max: number): readonly unknown[] {
    const value = record[key];
    if (!Array.isArray(value)) {
      this.report(path, 'WRONG_TYPE', 'Expected a list');
      return [];
    }
    if (value.length > max) {
      this.report(path, 'TOO_MANY_ITEMS', `At most ${String(max)} items are allowed`);
    }
    return value;
  }

  hostPatterns(record: UnknownRecord, key: string, path: string): string[] {
    return this.array(record, key, path, MAX_PATTERNS_PER_LIST).map((item, index) => {
      const itemPath = `${path}[${String(index)}]`;
      if (typeof item !== 'string') {
        this.report(itemPath, 'WRONG_TYPE', 'Expected a host pattern');
        return '';
      }
      const parsed = parseHostPattern(item);
      if (!parsed.ok) {
        this.report(
          itemPath,
          'INVALID_HOST_PATTERN',
          `Invalid host pattern (${parsed.error.code})`,
        );
      }
      return item.trim();
    });
  }
}

function readSource(reader: Reader, value: unknown, path: string): SourceRule {
  if (!isRecord(value)) {
    reader.report(path, 'WRONG_TYPE', 'Expected a source');
    return { id: '', name: '', enabled: false, builtIn: false, matchHosts: [], internalHosts: [] };
  }
  const id = reader.string(value, 'id', `${path}.id`);
  if (!SOURCE_ID_PATTERN.test(id)) {
    reader.report(`${path}.id`, 'INVALID_VALUE', 'Use lower-case letters, digits and hyphens');
  }
  const name = reader.string(value, 'name', `${path}.name`).trim();
  if (name === '') {
    reader.report(`${path}.name`, 'INVALID_VALUE', 'Name must not be empty');
  } else if (name.length > MAX_SOURCE_NAME_LENGTH) {
    reader.report(
      `${path}.name`,
      'TOO_LONG',
      `At most ${String(MAX_SOURCE_NAME_LENGTH)} characters are allowed`,
    );
  }
  const matchHosts = reader.hostPatterns(value, 'matchHosts', `${path}.matchHosts`);
  if (matchHosts.length === 0) {
    reader.report(`${path}.matchHosts`, 'INVALID_VALUE', 'At least one host is required');
  }
  return {
    id,
    name,
    enabled: reader.boolean(value, 'enabled', `${path}.enabled`),
    builtIn: reader.boolean(value, 'builtIn', `${path}.builtIn`),
    matchHosts,
    internalHosts: reader.hostPatterns(value, 'internalHosts', `${path}.internalHosts`),
  };
}

function isFileLinkBehavior(value: unknown): value is FileLinkBehavior {
  return FILE_LINK_BEHAVIORS.some((behavior) => behavior === value);
}

/** Validates a single source, for example one entered on the options page. */
export function validateSource(value: unknown): Result<SourceRule, readonly ConfigIssue[]> {
  const reader = new Reader();
  const source = readSource(reader, value, 'source');
  return reader.issues.length === 0 ? ok(source) : err(reader.issues);
}

/**
 * Validates configuration of the current schema version and returns a clean
 * copy without unknown fields. Older versions go through `migrateConfig` first.
 */
export function validateConfig(value: unknown): Result<Config, readonly ConfigIssue[]> {
  const reader = new Reader();
  if (!isRecord(value)) {
    reader.report('', 'WRONG_TYPE', 'Expected a configuration object');
    return err(reader.issues);
  }
  if (value['schemaVersion'] !== CONFIG_SCHEMA_VERSION) {
    reader.report(
      'schemaVersion',
      'INVALID_VALUE',
      `Expected schema version ${String(CONFIG_SCHEMA_VERSION)}`,
    );
  }

  const sources = reader
    .array(value, 'sources', 'sources', MAX_SOURCES)
    .map((item, index) => readSource(reader, item, `sources[${String(index)}]`));
  const seen = new Set<string>();
  sources.forEach((source, index) => {
    if (seen.has(source.id)) {
      reader.report(
        `sources[${String(index)}].id`,
        'DUPLICATE_SOURCE_ID',
        'Source id is not unique',
      );
    }
    seen.add(source.id);
  });

  const fileLinks = value['fileLinks'];
  if (!isFileLinkBehavior(fileLinks)) {
    reader.report(
      'fileLinks',
      'INVALID_VALUE',
      `Expected one of: ${FILE_LINK_BEHAVIORS.join(', ')}`,
    );
  }

  const config: Config = {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    enabled: reader.boolean(value, 'enabled', 'enabled'),
    sources,
    globalExceptions: reader.hostPatterns(value, 'globalExceptions', 'globalExceptions'),
    fileLinks: isFileLinkBehavior(fileLinks) ? fileLinks : 'default-browser',
    debugLogging: reader.boolean(value, 'debugLogging', 'debugLogging'),
  };
  return reader.issues.length === 0 ? ok(config) : err(reader.issues);
}
