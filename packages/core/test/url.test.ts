import { describe, expect, it } from 'vitest';
import { MAX_URL_LENGTH, validateOpenableUrl } from '../src/url.ts';

function codeOf(input: unknown): string {
  const result = validateOpenableUrl(input);
  return result.ok ? 'OK' : result.error.code;
}

describe('validateOpenableUrl', () => {
  it.each([
    ['https://example.com', 'https://example.com/'],
    ['http://example.com/a?b=c#d', 'http://example.com/a?b=c#d'],
    ['HTTPS://EXAMPLE.COM:443/', 'https://example.com/'],
    ['https://bücher.de/straße', 'https://xn--bcher-kva.de/stra%C3%9Fe'],
    ['https://example.com/?q=a|b^c{d}', 'https://example.com/?q=a|b^c{d}'],
    ['https://example.com/?q="x"', 'https://example.com/?q=%22x%22'],
    ['https://example.com/<script>', 'https://example.com/%3Cscript%3E'],
    [
      'https://eu.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com',
      'https://eu.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com',
    ],
  ])('accepts %s', (input, expected) => {
    expect(validateOpenableUrl(input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    [undefined, 'INVALID_URL'],
    [42, 'INVALID_URL'],
    ['', 'INVALID_URL'],
    ['not a url', 'URL_FORBIDDEN_CHARS'],
    ['https://example.com/a b', 'URL_FORBIDDEN_CHARS'],
    ['example.com', 'INVALID_URL'],
    ['https://', 'INVALID_URL'],
    ['javascript:alert(1)', 'UNSUPPORTED_SCHEME'],
    ['JaVaScRiPt:alert(1)', 'UNSUPPORTED_SCHEME'],
    ['file:///etc/passwd', 'UNSUPPORTED_SCHEME'],
    ['data:text/html,<b>x</b>', 'UNSUPPORTED_SCHEME'],
    ['vbscript:msgbox', 'UNSUPPORTED_SCHEME'],
    ['msteams:/l/chat', 'UNSUPPORTED_SCHEME'],
    ['mailto:a@example.com', 'UNSUPPORTED_SCHEME'],
    ['ftp://example.com/', 'UNSUPPORTED_SCHEME'],
    ['chrome://settings', 'UNSUPPORTED_SCHEME'],
    ['about:blank', 'UNSUPPORTED_SCHEME'],
    ['https://user:pass@example.com/', 'URL_HAS_CREDENTIALS'],
    ['https://bank.example@evil.test/', 'URL_HAS_CREDENTIALS'],
    ['https://example.com/\u0000', 'URL_FORBIDDEN_CHARS'],
    ['https://example.com/\r\nX-Injected: 1', 'URL_FORBIDDEN_CHARS'],
    ['https://exam\tple.com/', 'URL_FORBIDDEN_CHARS'],
    ['https://example.com/\u0085', 'URL_FORBIDDEN_CHARS'],
    ['https://example.com/\u{2028}', 'URL_FORBIDDEN_CHARS'],
    [' https://example.com/', 'URL_FORBIDDEN_CHARS'],
    ['https://example.com/" & calc.exe', 'URL_FORBIDDEN_CHARS'],
    ['https://example.com/?a=1\\"&b', 'URL_FORBIDDEN_CHARS'],
    ['https://example.com/?a=`id`', 'URL_FORBIDDEN_CHARS'],
  ])('rejects %j with %s', (input, code) => {
    expect(codeOf(input)).toBe(code);
  });

  it('never passes on shell metacharacters that survive serialization unquoted', () => {
    const result = validateOpenableUrl('https://example.com/?a=1&b=%7C|x');
    expect(result).toEqual({ ok: true, value: 'https://example.com/?a=1&b=%7C|x' });
  });

  it('accepts a URL of exactly the maximum length', () => {
    const prefix = 'https://example.com/';
    const input = prefix + 'a'.repeat(MAX_URL_LENGTH - prefix.length);
    expect(codeOf(input)).toBe('OK');
  });

  it('rejects a raw URL over the maximum length', () => {
    const input = 'https://example.com/' + 'a'.repeat(MAX_URL_LENGTH);
    expect(codeOf(input)).toBe('URL_TOO_LONG');
  });

  it('rejects a URL whose serialization grows over the maximum length', () => {
    const prefix = 'https://example.com/';
    const input = prefix + 'ä'.repeat(MAX_URL_LENGTH - prefix.length);
    expect(codeOf(input)).toBe('URL_TOO_LONG');
  });
});
