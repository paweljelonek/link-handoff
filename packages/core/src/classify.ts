import { FILE_LINK_HOSTS } from './config/defaults.ts';
import type { Config } from './config/schema.ts';
import { matchesAnyHostPattern, parseHostPattern, type HostPattern } from './hostPattern.ts';
import { OPENABLE_PROTOCOLS, validateOpenableUrl } from './url.ts';

export interface CompiledSource {
  readonly id: string;
  readonly matchHosts: readonly HostPattern[];
  readonly internalHosts: readonly HostPattern[];
}

/** Configuration with parsed host patterns, ready for repeated classification. */
export interface CompiledConfig {
  readonly enabled: boolean;
  /** Enabled sources only, in configuration order. */
  readonly sources: readonly CompiledSource[];
  readonly globalExceptions: readonly HostPattern[];
  /** File hosts that stay in the browser; empty when file links go to the default browser. */
  readonly keptFileHosts: readonly HostPattern[];
  readonly debugLogging: boolean;
}

export type IgnoreReason =
  'disabled' | 'source-not-configured' | 'invalid-target' | 'unsupported-scheme' | 'not-openable';

export type KeepReason = 'internal' | 'global-exception' | 'file-link';

export type NavigationDecision =
  /** Not a navigation this extension handles: leave it alone. */
  | { readonly kind: 'ignore'; readonly reason: IgnoreReason }
  /** A navigation from a source that deliberately stays in the browser. */
  | { readonly kind: 'keep'; readonly reason: KeepReason; readonly sourceId: string }
  /** An external link to hand off; `url` is the normalised form to open. */
  | { readonly kind: 'handoff'; readonly sourceId: string; readonly url: string };

const BLANK_TARGETS: readonly string[] = ['', 'about:blank'];

/**
 * Tells whether a new tab has not received its real address yet, as happens
 * when a page calls `window.open('')` and assigns the location afterwards.
 */
export function isPendingTarget(url: string): boolean {
  return BLANK_TARGETS.includes(url);
}

/** Parses host patterns, skipping invalid ones: `validateConfig` reports those to the user. */
function parsePatterns(patterns: readonly string[]): HostPattern[] {
  return patterns.flatMap((text) => {
    const parsed = parseHostPattern(text);
    return parsed.ok ? [parsed.value] : [];
  });
}

export function compileConfig(config: Config): CompiledConfig {
  return {
    enabled: config.enabled,
    sources: config.sources
      .filter((source) => source.enabled)
      .map((source) => ({
        id: source.id,
        matchHosts: parsePatterns(source.matchHosts),
        internalHosts: parsePatterns(source.internalHosts),
      })),
    globalExceptions: parsePatterns(config.globalExceptions),
    keptFileHosts: config.fileLinks === 'stay-in-browser' ? parsePatterns(FILE_LINK_HOSTS) : [],
    debugLogging: config.debugLogging,
  };
}

function parseWebUrl(text: string): URL | null {
  if (!URL.canParse(text)) {
    return null;
  }
  const url = new URL(text);
  return OPENABLE_PROTOCOLS.includes(url.protocol) ? url : null;
}

/** Finds the first enabled source whose hosts match the page that opened the new tab. */
export function findSource(config: CompiledConfig, sourceUrl: string): CompiledSource | null {
  const url = parseWebUrl(sourceUrl);
  if (url === null) {
    return null;
  }
  return config.sources.find((source) => matchesAnyHostPattern(source.matchHosts, url)) ?? null;
}

/** Decides what to do with a new tab opened from `sourceUrl` towards `targetUrl`. */
export function classifyNavigation(
  config: CompiledConfig,
  sourceUrl: string,
  targetUrl: string,
): NavigationDecision {
  if (!config.enabled) {
    return { kind: 'ignore', reason: 'disabled' };
  }
  const source = findSource(config, sourceUrl);
  if (source === null) {
    return { kind: 'ignore', reason: 'source-not-configured' };
  }
  if (!URL.canParse(targetUrl)) {
    return { kind: 'ignore', reason: 'invalid-target' };
  }
  const target = new URL(targetUrl);
  if (!OPENABLE_PROTOCOLS.includes(target.protocol)) {
    return { kind: 'ignore', reason: 'unsupported-scheme' };
  }

  const keep = (reason: KeepReason): NavigationDecision => ({
    kind: 'keep',
    reason,
    sourceId: source.id,
  });
  if (matchesAnyHostPattern(source.internalHosts, target)) {
    return keep('internal');
  }
  if (matchesAnyHostPattern(config.globalExceptions, target)) {
    return keep('global-exception');
  }
  if (matchesAnyHostPattern(config.keptFileHosts, target)) {
    return keep('file-link');
  }

  const openable = validateOpenableUrl(targetUrl);
  if (!openable.ok) {
    return { kind: 'ignore', reason: 'not-openable' };
  }
  return { kind: 'handoff', sourceId: source.id, url: openable.value };
}
