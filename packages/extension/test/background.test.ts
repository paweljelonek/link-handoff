import { describe, expect, it } from 'vitest';
import { SERVICE_WORKER_NAME } from '../src/background/index.ts';

describe('service worker entry point', () => {
  it('names the service worker after the product', () => {
    expect(SERVICE_WORKER_NAME).toBe('Link Handoff service worker');
  });
});
