import { describe, expect, it } from 'vitest';
import {
  matchesAnyHostPattern,
  matchesHostPattern,
  normalizeHostname,
  parseHostPattern,
  type HostPattern,
} from '../src/hostPattern.ts';

function pattern(input: string): HostPattern {
  const result = parseHostPattern(input);
  if (!result.ok) {
    throw new Error(`expected a valid pattern: ${input} (${result.error.code})`);
  }
  return result.value;
}

function matches(input: string, url: string): boolean {
  return matchesHostPattern(pattern(input), new URL(url));
}

describe('normalizeHostname', () => {
  it('lower-cases and drops the trailing dot', () => {
    expect(normalizeHostname('Example.COM.')).toBe('example.com');
    expect(normalizeHostname('example.com')).toBe('example.com');
  });
});

describe('parseHostPattern', () => {
  it.each([
    ['example.com', 'exact', 'example.com', null],
    ['  Example.COM  ', 'exact', 'example.com', null],
    ['example.com.', 'exact', 'example.com', null],
    ['*.example.com', 'subdomains', 'example.com', null],
    ['example.com:8443', 'exact', 'example.com', 8443],
    ['*.example.com:443', 'subdomains', 'example.com', 443],
    ['bücher.de', 'exact', 'xn--bcher-kva.de', null],
    ['*.BÜCHER.de', 'subdomains', 'xn--bcher-kva.de', null],
    ['xn--bcher-kva.de', 'exact', 'xn--bcher-kva.de', null],
    ['127.0.0.1', 'exact', '127.0.0.1', null],
    ['127.0.0.1:8080', 'exact', '127.0.0.1', 8080],
    ['[::1]', 'exact', '[::1]', null],
    ['[::1]:3000', 'exact', '[::1]', 3000],
    ['localhost', 'exact', 'localhost', null],
  ] as const)('parses %s', (input, kind, host, port) => {
    expect(parseHostPattern(input)).toEqual({
      ok: true,
      value: { source: input, kind, host, port },
    });
  });

  it.each([
    ['', 'EMPTY'],
    ['   ', 'EMPTY'],
    ['https://example.com', 'INVALID_CHARACTERS'],
    ['example.com/path', 'INVALID_CHARACTERS'],
    ['user@example.com', 'INVALID_CHARACTERS'],
    ['exa mple.com', 'INVALID_CHARACTERS'],
    ['example.com?x', 'INVALID_CHARACTERS'],
    ['example.com#x', 'INVALID_CHARACTERS'],
    ['example%2ecom', 'INVALID_CHARACTERS'],
    ['ex\\ample.com', 'INVALID_CHARACTERS'],
    ['*', 'INVALID_WILDCARD'],
    ['*example.com', 'INVALID_WILDCARD'],
    ['foo.*.com', 'INVALID_WILDCARD'],
    ['*.*.example.com', 'INVALID_WILDCARD'],
    ['*.127.0.0.1', 'INVALID_WILDCARD'],
    ['*.[::1]', 'INVALID_WILDCARD'],
    ['example.com:', 'INVALID_PORT'],
    ['example.com:0', 'INVALID_PORT'],
    ['example.com:65536', 'INVALID_PORT'],
    ['example.com:80a', 'INVALID_PORT'],
    ['example.com:123456', 'INVALID_PORT'],
    ['[::1]:x', 'INVALID_PORT'],
    ['.', 'INVALID_HOST'],
    ['::1', 'INVALID_HOST'],
    ['[::1', 'INVALID_HOST'],
    ['exa<mple.com', 'INVALID_HOST'],
  ] as const)('rejects %j with %s', (input, code) => {
    expect(parseHostPattern(input)).toEqual({ ok: false, error: { code, input } });
  });
});

describe('matchesHostPattern', () => {
  it('matches an exact host only', () => {
    expect(matches('example.com', 'https://example.com/a')).toBe(true);
    expect(matches('example.com', 'https://www.example.com/')).toBe(false);
    expect(matches('example.com', 'https://notexample.com/')).toBe(false);
    expect(matches('example.com', 'https://example.com.evil.net/')).toBe(false);
  });

  it('matches subdomains but not the apex for a wildcard', () => {
    expect(matches('*.example.com', 'https://a.example.com/')).toBe(true);
    expect(matches('*.example.com', 'https://a.b.example.com/')).toBe(true);
    expect(matches('*.example.com', 'https://example.com/')).toBe(false);
    expect(matches('*.example.com', 'https://badexample.com/')).toBe(false);
  });

  it('ignores letter case and the trailing dot of the URL host', () => {
    expect(matches('example.com', 'https://EXAMPLE.com./')).toBe(true);
    expect(matches('*.example.com', 'https://WWW.Example.Com/')).toBe(true);
  });

  it('matches internationalised names in either form', () => {
    expect(matches('bücher.de', 'https://xn--bcher-kva.de/')).toBe(true);
    expect(matches('xn--bcher-kva.de', 'https://bücher.de/')).toBe(true);
    expect(matches('*.bücher.de', 'https://shop.BÜCHER.de/')).toBe(true);
  });

  it('matches any port when the pattern has none', () => {
    expect(matches('example.com', 'https://example.com:8443/')).toBe(true);
    expect(matches('example.com', 'http://example.com/')).toBe(true);
  });

  it('requires the port when the pattern has one, using scheme defaults', () => {
    expect(matches('example.com:8443', 'https://example.com:8443/')).toBe(true);
    expect(matches('example.com:8443', 'https://example.com/')).toBe(false);
    expect(matches('example.com:443', 'https://example.com/')).toBe(true);
    expect(matches('example.com:80', 'http://example.com/')).toBe(true);
    expect(matches('example.com:80', 'https://example.com/')).toBe(false);
  });

  it('does not match a port-specific pattern for schemes without a default port', () => {
    expect(matches('example.com:21', 'ftp://example.com/')).toBe(false);
    expect(matches('example.com:22', 'ssh://example.com/')).toBe(false);
  });

  it('matches IP addresses exactly', () => {
    expect(matches('127.0.0.1', 'http://127.0.0.1:8080/')).toBe(true);
    expect(matches('[::1]:3000', 'http://[::1]:3000/')).toBe(true);
    expect(matches('[::1]', 'http://[0:0::1]/')).toBe(true);
  });
});

describe('matchesAnyHostPattern', () => {
  it('reports whether at least one pattern matches', () => {
    const patterns = [pattern('a.com'), pattern('*.b.com')];
    expect(matchesAnyHostPattern(patterns, new URL('https://x.b.com/'))).toBe(true);
    expect(matchesAnyHostPattern(patterns, new URL('https://c.com/'))).toBe(false);
    expect(matchesAnyHostPattern([], new URL('https://a.com/'))).toBe(false);
  });
});
