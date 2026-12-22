/** Current version of the stored configuration format. */
export const CONFIG_SCHEMA_VERSION = 1;

/** What happens to SharePoint and OneDrive file links opened from a source. */
export const FILE_LINK_BEHAVIORS = ['default-browser', 'stay-in-browser'] as const;
export type FileLinkBehavior = (typeof FILE_LINK_BEHAVIORS)[number];

/** A site whose new tabs are inspected, with the hosts that belong to it. */
export interface SourceRule {
  /** Stable identifier: lower-case letters, digits and hyphens. */
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  /** Built-in sources can be edited and disabled, but not removed. */
  readonly builtIn: boolean;
  /** Host patterns that identify a tab of this source. */
  readonly matchHosts: readonly string[];
  /** Host patterns of link targets that stay in the browser. */
  readonly internalHosts: readonly string[];
}

export interface Config {
  readonly schemaVersion: typeof CONFIG_SCHEMA_VERSION;
  /** Global switch, toggled by clicking the extension icon. */
  readonly enabled: boolean;
  readonly sources: readonly SourceRule[];
  /** Host patterns that always stay in the browser, whatever the source. */
  readonly globalExceptions: readonly string[];
  readonly fileLinks: FileLinkBehavior;
  /** Asks the native host to write detailed logs, including URLs. */
  readonly debugLogging: boolean;
}
