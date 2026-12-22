/** The subset of a `chrome.storage` area the extension relies on. */
export interface KeyValueArea {
  getAll(): Promise<Readonly<Record<string, unknown>>>;
  set(items: Readonly<Record<string, unknown>>): Promise<void>;
  remove(keys: readonly string[]): Promise<void>;
}
