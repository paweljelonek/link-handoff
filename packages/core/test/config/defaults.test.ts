import { describe, expect, it } from 'vitest';
import {
  FILE_LINK_HOSTS,
  MICROSOFT_SIGN_IN_HOSTS,
  TEAMS_HOSTS,
  TEAMS_SOURCE_ID,
  createDefaultConfig,
} from '../../src/config/defaults.ts';
import { validateConfig } from '../../src/config/validate.ts';
import { parseHostPattern } from '../../src/hostPattern.ts';

describe('default configuration', () => {
  it('is valid', () => {
    expect(validateConfig(createDefaultConfig())).toEqual({
      ok: true,
      value: createDefaultConfig(),
    });
  });

  it('is enabled, sends file links to the default browser and keeps debug logging off', () => {
    const config = createDefaultConfig();
    expect(config.enabled).toBe(true);
    expect(config.fileLinks).toBe('default-browser');
    expect(config.debugLogging).toBe(false);
    expect(config.globalExceptions).toEqual([]);
  });

  it('contains the built-in Teams source', () => {
    const [teams] = createDefaultConfig().sources;
    expect(teams?.id).toBe(TEAMS_SOURCE_ID);
    expect(teams?.builtIn).toBe(true);
    expect(teams?.matchHosts).toEqual(TEAMS_HOSTS);
    expect(teams?.internalHosts).toEqual(
      expect.arrayContaining([...TEAMS_HOSTS, ...MICROSOFT_SIGN_IN_HOSTS]),
    );
  });

  it('does not treat file hosts as internal by default', () => {
    const [teams] = createDefaultConfig().sources;
    for (const host of FILE_LINK_HOSTS) {
      expect(teams?.internalHosts).not.toContain(host);
    }
  });

  it('only contains valid host patterns', () => {
    for (const host of [...TEAMS_HOSTS, ...MICROSOFT_SIGN_IN_HOSTS, ...FILE_LINK_HOSTS]) {
      expect(parseHostPattern(host).ok).toBe(true);
    }
  });

  it('returns a new object each time', () => {
    expect(createDefaultConfig()).not.toBe(createDefaultConfig());
    expect(createDefaultConfig().sources[0]?.matchHosts).not.toBe(TEAMS_HOSTS);
  });
});
