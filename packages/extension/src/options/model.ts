import {
  PRODUCT_NAME,
  type Config,
  type ConfigIssue,
  type HostInfo,
  type MigrationError,
  type Result,
} from '@link-handoff/core';
import type { HandoffError } from '../background/ports.ts';
import type { SaveError } from '../storage/configStore.ts';
import type { HostStatus } from '../storage/hostStatus.ts';

/** Splits a text area into host patterns: one per line (commas also accepted), blanks dropped. */
export function parseHostList(text: string): string[] {
  return text
    .split(/[\r\n,]+/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export function formatHostList(hosts: readonly string[]): string {
  return hosts.join('\n');
}

const MAX_ID_LENGTH = 48;
/** Latin letters that Unicode normalisation does not split into a base letter and a mark. */
const TRANSLITERATION: Readonly<Record<string, string>> = {
  ł: 'l',
  đ: 'd',
  ø: 'o',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
};
const FALLBACK_ID = 'source';
const FIRST_SUFFIX = 2;

/** Derives a unique source id (lower-case letters, digits, hyphens) from a name. */
export function sourceIdFromName(name: string, taken: ReadonlySet<string>): string {
  const slug = name
    .normalize('NFKD')
    // Drop combining marks left by NFKD, so that accented letters keep their base letter.
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[łđøßæœ]/g, (letter) => TRANSLITERATION[letter] ?? '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_ID_LENGTH)
    .replace(/-+$/, '');
  const base = slug === '' ? FALLBACK_ID : slug;
  if (!taken.has(base)) {
    return base;
  }
  let suffix = FIRST_SUFFIX;
  while (taken.has(`${base}-${String(suffix)}`)) {
    suffix += 1;
  }
  return `${base}-${String(suffix)}`;
}

const FIELD_LABELS: Readonly<Record<string, string>> = {
  id: 'Id',
  name: 'Name',
  enabled: 'Enabled',
  builtIn: 'Built in',
  matchHosts: 'Source hosts',
  internalHosts: 'Hosts kept in this browser',
  globalExceptions: 'Always keep in this browser',
  fileLinks: 'SharePoint and OneDrive files',
  debugLogging: 'Detailed log',
  schemaVersion: 'Format version',
  sources: 'Sources',
};

const ISSUE_PATH = /^(?:sources\[(?<source>\d+)\]\.?)?(?<field>[A-Za-z]+)?(?:\[(?<item>\d+)\])?$/;

/** Turns a validation issue into a sentence that names the field the way the page does. */
export function describeIssue(issue: ConfigIssue, config: Config): string {
  const match = ISSUE_PATH.exec(issue.path)?.groups ?? {};
  const parts: string[] = [];
  const sourceIndex = match['source'];
  if (sourceIndex !== undefined) {
    const source = config.sources[Number(sourceIndex)];
    parts.push(`Source “${source?.name ?? sourceIndex}”`);
  }
  const field = match['field'];
  if (field !== undefined) {
    parts.push(FIELD_LABELS[field] ?? field);
  }
  const item = match['item'];
  if (item !== undefined) {
    parts.push(`line ${String(Number(item) + 1)}`);
  }
  const where = parts.length === 0 ? 'Settings' : parts.join(', ');
  return `${where}: ${issue.message}.`;
}

/** Messages to show when saving failed. */
export function describeSaveError(error: SaveError, config: Config): string[] {
  switch (error.code) {
    case 'INVALID_CONFIG':
      return error.issues.map((issue) => describeIssue(issue, config));
    case 'ITEM_TOO_LARGE':
      return [
        `Too many hosts in “${error.key}” to sync between devices (${String(error.bytes)} bytes). Remove some entries.`,
      ];
    case 'TOTAL_TOO_LARGE':
      return [
        `The settings are too large to sync between devices (${String(error.bytes)} bytes). Remove some sources or hosts.`,
      ];
    case 'STORAGE_FAILED':
      return [`The browser could not save the settings: ${error.message}`];
  }
}

export function describeLoadProblem(problem: MigrationError): string {
  return (
    `Saved settings could not be read (${problem.code}): ${problem.message}. ` +
    'Default settings are in use until you save.'
  );
}

export type Tone = 'ok' | 'warning' | 'error' | 'neutral';

export interface StatusMessage {
  readonly tone: Tone;
  readonly text: string;
}

const VERSION_MISMATCH = 'The native host and the extension versions do not match. Update both.';

/** Advice for the errors a user can act on; others are shown with their code. */
const ERROR_ADVICE: Partial<Record<HandoffError['code'], string>> = {
  HOST_NOT_FOUND:
    'The native host is not installed. Links open in this browser until you install it.',
  HOST_FORBIDDEN:
    'The native host is installed for a different extension id. Reinstall it with this extension’s id.',
  HOST_TIMEOUT: 'The native host did not answer in time.',
  UNSUPPORTED_VERSION: VERSION_MISMATCH,
  HOST_PROTOCOL_MISMATCH: VERSION_MISMATCH,
};

function describeHandoffError(error: HandoffError): string {
  return (
    ERROR_ADVICE[error.code] ??
    `The native host reported a problem (${error.code}): ${error.message}`
  );
}

export function describeHostStatus(status: HostStatus): StatusMessage {
  switch (status.state) {
    case 'unknown':
      return { tone: 'neutral', text: 'Not checked yet. Use “Test connection”.' };
    case 'ok':
      return { tone: 'ok', text: 'The native host is working.' };
    case 'error':
      return { tone: 'error', text: describeHandoffError(status.error) };
  }
}

export function describePing(result: Result<HostInfo, HandoffError>): StatusMessage {
  if (!result.ok) {
    return { tone: 'error', text: describeHandoffError(result.error) };
  }
  const { version, platform } = result.value;
  return {
    tone: 'ok',
    text: `Connected to the ${PRODUCT_NAME} native host ${version} (${platform}).`,
  };
}

/** Operating system names as reported by `runtime.getPlatformInfo`. */
export type BrowserOs = 'linux' | 'mac' | 'win' | 'other';

export function toBrowserOs(os: string): BrowserOs {
  return os === 'linux' || os === 'mac' || os === 'win' ? os : 'other';
}

export function installSteps(os: BrowserOs): string[] {
  const download =
    'Download the native host package for your system from the Link Handoff releases and extract it.';
  const finish = ['Restart the browser.', 'Come back here and click “Test connection”.'];
  switch (os) {
    case 'linux':
      return [
        `${download} (link-handoff-host-linux-x64)`,
        'In a terminal, in the extracted folder, run: ./install.sh',
        ...finish,
      ];
    case 'mac':
      return [
        `${download} (link-handoff-host-darwin-arm64 for Apple silicon, link-handoff-host-darwin-x64 for Intel)`,
        'In Terminal, in the extracted folder, run: ./install.sh',
        ...finish,
      ];
    case 'win':
      return [
        `${download} (link-handoff-host-win32-x64)`,
        'In the extracted folder, run: powershell -ExecutionPolicy Bypass -File .\\install.ps1',
        ...finish,
      ];
    case 'other':
      return ['The native host is available for Linux, macOS and Windows only.'];
  }
}
