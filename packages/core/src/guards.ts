export type UnknownRecord = Readonly<Record<string, unknown>>;

/** Tells whether an untrusted value is a plain object (not null, not an array). */
export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
