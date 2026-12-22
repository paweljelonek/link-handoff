import { describe, expect, it } from 'vitest';
import { validateOpenableUrl } from '../src/url.ts';
// Shared with the native host's tests (native-host/internal/urlcheck).
import vectorsFile from '../../../testdata/handoff-urls.json' with { type: 'json' };

type VectorInput = string | { prefix: string; pad: string; length: number };
interface Vector {
  name: string;
  input: VectorInput;
  extension: { ok: true; value: string } | { ok: false; code: string };
  host: { ok: true } | { ok: false; code: string };
}

const vectors = vectorsFile.vectors as Vector[];

function expand(input: VectorInput): string {
  return typeof input === 'string' ? input : input.prefix.padEnd(input.length, input.pad);
}

describe('shared URL vectors', () => {
  it('has vectors', () => {
    expect(vectors.length).toBeGreaterThan(0);
  });

  it.each(vectors.map((vector) => [vector.name, vector] as const))('%s', (_name, vector) => {
    const result = validateOpenableUrl(expand(vector.input));
    expect(
      result.ok ? { ok: true, value: result.value } : { ok: false, code: result.error.code },
    ).toEqual(vector.extension);
  });
});
