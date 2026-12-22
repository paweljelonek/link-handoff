import { describe, expect, it } from 'vitest';
import {
  classifyNavigation,
  compileConfig,
  findSource,
  isPendingTarget,
  type CompiledConfig,
} from '../src/classify.ts';
import { createDefaultConfig, createTeamsSource } from '../src/config/defaults.ts';
import type { Config } from '../src/config/schema.ts';

const TEAMS = 'https://teams.microsoft.com/v2/';

const outlook = {
  id: 'outlook',
  name: 'Outlook',
  enabled: true,
  builtIn: false,
  matchHosts: ['outlook.office.com'],
  internalHosts: ['outlook.office.com'],
};

function compiled(changes: Partial<Config> = {}): CompiledConfig {
  return compileConfig({ ...createDefaultConfig(), ...changes });
}

function decide(target: string, source = TEAMS, config = compiled()): string {
  const decision = classifyNavigation(config, source, target);
  return decision.kind === 'handoff'
    ? `handoff:${decision.url}`
    : `${decision.kind}:${decision.reason}`;
}

describe('isPendingTarget', () => {
  it.each([
    ['', true],
    ['about:blank', true],
    ['about:blank#x', false],
    ['https://example.com/', false],
  ])('%j -> %s', (url, expected) => {
    expect(isPendingTarget(url)).toBe(expected);
  });
});

describe('compileConfig', () => {
  it('keeps only enabled sources', () => {
    const config = compiled({
      sources: [{ ...createTeamsSource(), enabled: false }, outlook],
    });
    expect(config.sources.map((source) => source.id)).toEqual(['outlook']);
  });

  it('skips invalid patterns that validation would report', () => {
    const config = compiled({ globalExceptions: ['ok.example', 'https://bad'] });
    expect(config.globalExceptions.map((pattern) => pattern.host)).toEqual(['ok.example']);
  });

  it('carries the debug logging flag', () => {
    expect(compiled().debugLogging).toBe(false);
    expect(compiled({ debugLogging: true }).debugLogging).toBe(true);
  });

  it('keeps file hosts only when file links stay in the browser', () => {
    expect(compiled().keptFileHosts).toEqual([]);
    expect(compiled({ fileLinks: 'stay-in-browser' }).keptFileHosts.length).toBeGreaterThan(0);
  });
});

describe('findSource', () => {
  it.each([
    'https://teams.microsoft.com/_#/conversations',
    'https://teams.cloud.microsoft/',
    'https://teams.live.com/v2/',
    'https://emea.teams.microsoft.com/',
  ])('finds Teams for %s', (url) => {
    expect(findSource(compiled(), url)?.id).toBe('teams');
  });

  it.each([
    'https://example.com/',
    'chrome://newtab/',
    'about:blank',
    'not a url',
    'https://teams.microsoft.com.evil.test/',
  ])('finds nothing for %s', (url) => {
    expect(findSource(compiled(), url)).toBeNull();
  });

  it('returns the first matching source in configuration order', () => {
    const config = compiled({ sources: [outlook, { ...outlook, id: 'second' }] });
    expect(findSource(config, 'https://outlook.office.com/mail/')?.id).toBe('outlook');
  });
});

describe('classifyNavigation', () => {
  it('hands off an external link from Teams', () => {
    expect(decide('https://example.com/page?x=1')).toBe('handoff:https://example.com/page?x=1');
  });

  it('hands off Safe Links wrappers, which redirect in the default browser', () => {
    const url = 'https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com';
    expect(decide(url)).toBe(`handoff:${url}`);
  });

  it('normalises the URL that is handed off', () => {
    expect(decide('HTTPS://Example.COM')).toBe('handoff:https://example.com/');
  });

  it('ignores everything when disabled', () => {
    expect(decide('https://example.com/', TEAMS, compiled({ enabled: false }))).toBe(
      'ignore:disabled',
    );
  });

  it('ignores tabs opened from pages that are not a source', () => {
    expect(decide('https://example.com/', 'https://example.org/')).toBe(
      'ignore:source-not-configured',
    );
  });

  it('ignores tabs opened from a disabled source', () => {
    const config = compiled({ sources: [{ ...createTeamsSource(), enabled: false }] });
    expect(decide('https://example.com/', TEAMS, config)).toBe('ignore:source-not-configured');
  });

  it.each([
    ['https://teams.microsoft.com/l/chat/0/0?users=a@example.com', 'keep:internal'],
    ['https://teams.microsoft.com/l/meetup-join/19%3ameeting', 'keep:internal'],
    ['https://teams.cloud.microsoft/l/channel/19%3a', 'keep:internal'],
    ['https://login.microsoftonline.com/common/oauth2', 'keep:internal'],
    ['https://login.live.com/', 'keep:internal'],
    ['https://statics.teams.cdn.office.net/x', 'keep:internal'],
  ])('keeps %s', (url, expected) => {
    expect(decide(url)).toBe(expected);
  });

  it('keeps global exceptions', () => {
    const config = compiled({ globalExceptions: ['*.intranet.example'] });
    expect(decide('https://wiki.intranet.example/', TEAMS, config)).toBe('keep:global-exception');
  });

  it.each([
    'https://contoso.sharepoint.com/:w:/r/sites/x/doc.docx',
    'https://contoso-my.sharepoint.com/personal/a/Documents/x.xlsx',
    'https://onedrive.live.com/?id=1',
    'https://1drv.ms/w/s!abc',
  ])('sends file link %s to the default browser by default', (url) => {
    expect(decide(url)).toBe(`handoff:${new URL(url).href}`);
  });

  it('keeps file links when configured to stay in the browser', () => {
    const config = compiled({ fileLinks: 'stay-in-browser' });
    expect(decide('https://contoso.sharepoint.com/x', TEAMS, config)).toBe('keep:file-link');
  });

  it('applies the internal hosts of the matching source only', () => {
    const config = compiled({ sources: [createTeamsSource(), outlook] });
    expect(decide('https://outlook.office.com/mail/', TEAMS, config)).toBe(
      'handoff:https://outlook.office.com/mail/',
    );
    expect(decide('https://outlook.office.com/x', 'https://outlook.office.com/', config)).toBe(
      'keep:internal',
    );
  });

  it.each([
    ['mailto:someone@example.com', 'ignore:unsupported-scheme'],
    ['msteams:/l/chat/0/0', 'ignore:unsupported-scheme'],
    ['blob:https://teams.microsoft.com/1234', 'ignore:unsupported-scheme'],
    ['about:blank', 'ignore:unsupported-scheme'],
    ['javascript:alert(1)', 'ignore:unsupported-scheme'],
    ['not a url', 'ignore:invalid-target'],
    ['https://user:pass@example.com/', 'ignore:not-openable'],
    [`https://example.com/${'a'.repeat(9000)}`, 'ignore:not-openable'],
  ])('ignores %s', (url, expected) => {
    expect(decide(url)).toBe(expected);
  });
});
