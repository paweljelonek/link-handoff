import { afterEach, describe, expect, it, vi } from 'vitest';
import { main } from '../src/main.ts';

describe('native host entry point', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports its name on stderr and exits successfully', () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    expect(main()).toBe(0);
    expect(write).toHaveBeenCalledWith('Link Handoff native host\n');
  });
});
