import { describe, expect, it, vi } from 'vitest';
import { createConsoleLogger } from '../../src/background/logger.ts';

describe('createConsoleLogger', () => {
  it('prefixes messages', () => {
    const target = { debug: vi.fn(), error: vi.fn() };
    const logger = createConsoleLogger(target);

    logger.debug('event', { a: 1 });
    logger.error('failed');

    expect(target.debug).toHaveBeenCalledWith('[Link Handoff]', 'event', { a: 1 });
    expect(target.error).toHaveBeenCalledWith('[Link Handoff]', 'failed', '');
  });
});
