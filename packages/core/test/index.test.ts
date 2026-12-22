import { describe, expect, it } from 'vitest';
import { PRODUCT_NAME } from '../src/index.ts';

describe('core entry point', () => {
  it('exposes the product name', () => {
    expect(PRODUCT_NAME).toBe('Link Handoff');
  });
});
