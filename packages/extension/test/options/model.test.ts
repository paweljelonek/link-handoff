import { createDefaultConfig, createTeamsSource } from '@link-handoff/core';
import { describe, expect, it } from 'vitest';
import {
  describeHostStatus,
  describeIssue,
  describeLoadProblem,
  describePing,
  describeSaveError,
  formatHostList,
  installSteps,
  parseHostList,
  sourceIdFromName,
  toBrowserOs,
} from '../../src/options/model.ts';

const config = {
  ...createDefaultConfig(),
  sources: [
    createTeamsSource(),
    { ...createTeamsSource(), id: 'outlook', name: 'Outlook', builtIn: false },
  ],
};

describe('host lists', () => {
  it('parses lines and commas, trimming blanks', () => {
    expect(parseHostList(' a.com \r\n\n*.b.com, c.com,\n')).toEqual(['a.com', '*.b.com', 'c.com']);
    expect(parseHostList('')).toEqual([]);
  });

  it('formats one host per line', () => {
    expect(formatHostList(['a.com', 'b.com'])).toBe('a.com\nb.com');
  });
});

describe('sourceIdFromName', () => {
  it.each([
    ['Outlook on the web', 'outlook-on-the-web'],
    ['  Żółta Łódź!  ', 'zolta-lodz'],
    ['Straße Æon Øre', 'strasse-aeon-ore'],
    ['***', 'source'],
    ['x'.repeat(60), 'x'.repeat(48)],
  ])('%j -> %j', (name, id) => {
    expect(sourceIdFromName(name, new Set())).toBe(id);
  });

  it('adds a suffix to stay unique', () => {
    expect(sourceIdFromName('Teams', new Set(['teams']))).toBe('teams-2');
    expect(sourceIdFromName('Teams', new Set(['teams', 'teams-2']))).toBe('teams-3');
  });
});

describe('describeIssue', () => {
  it.each([
    [
      'sources[1].internalHosts[2]',
      'Source “Outlook”, Hosts kept in this browser, line 3: Invalid host pattern.',
    ],
    ['sources[0].name', 'Source “Microsoft Teams”, Name: Invalid host pattern.'],
    ['sources[5].id', 'Source “5”, Id: Invalid host pattern.'],
    ['globalExceptions[0]', 'Always keep in this browser, line 1: Invalid host pattern.'],
    ['sources', 'Sources: Invalid host pattern.'],
    ['sources[1]', 'Source “Outlook”: Invalid host pattern.'],
    ['', 'Settings: Invalid host pattern.'],
    ['unknownField', 'unknownField: Invalid host pattern.'],
  ])('describes %j', (path, text) => {
    expect(
      describeIssue(
        { path, code: 'INVALID_HOST_PATTERN', message: 'Invalid host pattern' },
        config,
      ),
    ).toBe(text);
  });
});

describe('describeSaveError', () => {
  it('lists validation issues', () => {
    expect(
      describeSaveError(
        {
          code: 'INVALID_CONFIG',
          issues: [{ path: 'fileLinks', code: 'INVALID_VALUE', message: 'Bad value' }],
        },
        config,
      ),
    ).toEqual(['SharePoint and OneDrive files: Bad value.']);
  });

  it.each([
    [
      { code: 'ITEM_TOO_LARGE', key: 'source:outlook', bytes: 9000 } as const,
      'Too many hosts in “source:outlook”',
    ],
    [{ code: 'TOTAL_TOO_LARGE', bytes: 120000 } as const, 'too large to sync'],
    [{ code: 'STORAGE_FAILED', message: 'quota' } as const, 'could not save the settings: quota'],
  ])('describes %j', (error, text) => {
    expect(describeSaveError(error, config).join()).toContain(text);
  });
});

describe('describeLoadProblem', () => {
  it('explains that defaults are used', () => {
    expect(
      describeLoadProblem({ code: 'NEWER_VERSION', message: 'Version 9 is newer', issues: [] }),
    ).toBe(
      'Saved settings could not be read (NEWER_VERSION): Version 9 is newer. Default settings are in use until you save.',
    );
  });
});

describe('host status messages', () => {
  it('describes each stored status', () => {
    expect(describeHostStatus({ state: 'unknown' }).tone).toBe('neutral');
    expect(describeHostStatus({ state: 'ok', at: 1 })).toEqual({
      tone: 'ok',
      text: 'The native host is working.',
    });
    expect(
      describeHostStatus({
        state: 'error',
        error: { origin: 'client', code: 'HOST_NOT_FOUND', message: '' },
        at: 1,
      }).text,
    ).toContain('not installed');
  });

  it.each([
    ['HOST_FORBIDDEN', 'different extension id'],
    ['HOST_TIMEOUT', 'did not answer in time'],
    ['HOST_PROTOCOL_MISMATCH', 'versions do not match'],
    ['HOST_EXITED', 'reported a problem (HOST_EXITED): boom'],
  ] as const)('explains %s', (code, text) => {
    expect(
      describePing({ ok: false, error: { origin: 'client', code, message: 'boom' } }).text,
    ).toContain(text);
  });

  it('explains a version error from the host', () => {
    const result = describePing({
      ok: false,
      error: { origin: 'host', code: 'UNSUPPORTED_VERSION', message: '' },
    });
    expect(result.text).toContain('versions do not match');
  });

  it('describes a successful ping', () => {
    expect(
      describePing({
        ok: true,
        value: { version: '0.1.0', platform: 'linux', protocol: { min: 1, max: 1 } },
      }),
    ).toEqual({ tone: 'ok', text: 'Connected to the Link Handoff native host 0.1.0 (linux).' });
  });
});

describe('install instructions', () => {
  it('maps browser platform names', () => {
    expect(toBrowserOs('mac')).toBe('mac');
    expect(toBrowserOs('cros')).toBe('other');
  });

  it.each([
    ['linux', './install.sh'],
    ['mac', 'link-handoff-host-darwin-arm64 for Apple silicon'],
    ['win', 'install.ps1'],
    ['other', 'Linux, macOS and Windows only'],
  ] as const)('gives steps for %s', (os, text) => {
    expect(installSteps(os).join('\n')).toContain(text);
  });
});
