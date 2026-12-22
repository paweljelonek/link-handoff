import { describe, expect, it } from 'vitest';
import { err, ok } from '../src/result.ts';

describe('result', () => {
  it('wraps a success value', () => {
    expect(ok(42)).toEqual({ ok: true, value: 42 });
  });

  it('wraps an error', () => {
    expect(err('BOOM')).toEqual({ ok: false, error: 'BOOM' });
  });
});
