import { err, ok, type Result } from './result.ts';

/**
 * Host patterns select sites by host name and, optionally, port:
 *
 * - `example.com` matches only `example.com`.
 * - `*.example.com` matches every subdomain of `example.com`, but not `example.com` itself.
 * - `example.com:8443` and `*.example.com:8443` additionally require that port.
 *   Without a port the pattern matches any port.
 *
 * Hosts are normalised the way browsers do: lower case, IDN converted to punycode,
 * trailing dot of a fully qualified name removed.
 */
export interface HostPattern {
  readonly source: string;
  readonly kind: 'exact' | 'subdomains';
  readonly host: string;
  readonly port: number | null;
}

export type HostPatternErrorCode =
  'EMPTY' | 'INVALID_CHARACTERS' | 'INVALID_WILDCARD' | 'INVALID_PORT' | 'INVALID_HOST';

export interface HostPatternError {
  readonly code: HostPatternErrorCode;
  readonly input: string;
}

const WILDCARD_PREFIX = '*.';
const MIN_PORT = 1;
const MAX_PORT = 65_535;
const PORT_DIGITS = /^\d{1,5}$/;
/** Characters that never belong to a host pattern (scheme, path, credentials, whitespace). */
const FORBIDDEN_PATTERN_CHARACTERS = /[\s/\\@?#%]/u;
const IPV6_WITH_OPTIONAL_PORT = /^(?<host>\[[^\]]+\])(?::(?<port>.*))?$/;
const IPV4_ADDRESS = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const DEFAULT_PORTS: Readonly<Record<string, number>> = { 'http:': 80, 'https:': 443 };

/** Lower-cases a host name and drops the trailing dot of a fully qualified name. */
export function normalizeHostname(hostname: string): string {
  const lower = hostname.toLowerCase();
  return lower.endsWith('.') ? lower.slice(0, -1) : lower;
}

function isIpAddress(host: string): boolean {
  return host.startsWith('[') || IPV4_ADDRESS.test(host);
}

function splitPort(text: string): { host: string; port: string | null } {
  const ipv6 = IPV6_WITH_OPTIONAL_PORT.exec(text)?.groups;
  if (ipv6) {
    return { host: ipv6['host'] ?? '', port: ipv6['port'] ?? null };
  }
  const separator = text.lastIndexOf(':');
  if (separator === -1) {
    return { host: text, port: null };
  }
  return { host: text.slice(0, separator), port: text.slice(separator + 1) };
}

function parsePort(text: string | null): Result<number | null, 'INVALID_PORT'> {
  if (text === null) {
    return ok(null);
  }
  if (!PORT_DIGITS.test(text)) {
    return err('INVALID_PORT');
  }
  const port = Number(text);
  return port >= MIN_PORT && port <= MAX_PORT ? ok(port) : err('INVALID_PORT');
}

/** Normalises a host through the WHATWG URL parser, rejecting anything that is not a bare host. */
function normalizeHost(host: string): string | null {
  if (host === '' || host.includes(':') !== host.startsWith('[')) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(`http://${host}/`);
  } catch {
    return null;
  }
  const normalized = normalizeHostname(url.hostname);
  return normalized === '' ? null : normalized;
}

export function parseHostPattern(input: string): Result<HostPattern, HostPatternError> {
  const fail = (code: HostPatternErrorCode): Result<never, HostPatternError> =>
    err({ code, input });

  const text = input.trim();
  if (text === '') {
    return fail('EMPTY');
  }
  if (FORBIDDEN_PATTERN_CHARACTERS.test(text)) {
    return fail('INVALID_CHARACTERS');
  }

  const isWildcard = text.startsWith(WILDCARD_PREFIX);
  const rest = isWildcard ? text.slice(WILDCARD_PREFIX.length) : text;
  if (rest.includes('*')) {
    return fail('INVALID_WILDCARD');
  }

  const parts = splitPort(rest);
  const port = parsePort(parts.port);
  if (!port.ok) {
    return fail(port.error);
  }

  const host = normalizeHost(parts.host);
  if (host === null) {
    return fail('INVALID_HOST');
  }
  if (isWildcard && isIpAddress(host)) {
    return fail('INVALID_WILDCARD');
  }

  return ok({ source: input, kind: isWildcard ? 'subdomains' : 'exact', host, port: port.value });
}

function effectivePort(url: URL): number | null {
  if (url.port !== '') {
    return Number(url.port);
  }
  return DEFAULT_PORTS[url.protocol] ?? null;
}

/** Tells whether the URL's host (and port, when the pattern has one) matches the pattern. */
export function matchesHostPattern(pattern: HostPattern, url: URL): boolean {
  if (pattern.port !== null && effectivePort(url) !== pattern.port) {
    return false;
  }
  const host = normalizeHostname(url.hostname);
  if (pattern.kind === 'exact') {
    return host === pattern.host;
  }
  return host.endsWith(`.${pattern.host}`);
}

export function matchesAnyHostPattern(patterns: readonly HostPattern[], url: URL): boolean {
  return patterns.some((pattern) => matchesHostPattern(pattern, url));
}
