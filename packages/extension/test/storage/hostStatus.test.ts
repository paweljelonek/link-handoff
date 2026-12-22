import { describe, expect, it } from 'vitest';
import type { HandoffError } from '../../src/background/ports.ts';
import { HOST_STATUS_KEY, HostStatusStore, readHostStatus } from '../../src/storage/hostStatus.ts';
import { MemoryArea } from './memoryArea.ts';

const missing: HandoffError = { origin: 'client', code: 'HOST_NOT_FOUND', message: 'not found' };

describe('HostStatusStore', () => {
  it('stores failures and successes with a time stamp', async () => {
    const area = new MemoryArea();
    let now = 100;
    const store = new HostStatusStore(area, () => now);

    await store.reportFailure(missing);
    expect(readHostStatus(area.items)).toEqual({ state: 'error', error: missing, at: 100 });

    now = 200;
    await store.reportSuccess();
    expect(readHostStatus(area.items)).toEqual({ state: 'ok', at: 200 });
  });

  it('does not write repeated successes', async () => {
    const area = new MemoryArea();
    const store = new HostStatusStore(area, () => 1);

    await store.reportSuccess();
    await store.reportSuccess();

    expect(area.writes).toBe(1);
  });
});

describe('readHostStatus', () => {
  it.each([
    [{}, { state: 'unknown' }],
    [{ [HOST_STATUS_KEY]: 'x' }, { state: 'unknown' }],
    [{ [HOST_STATUS_KEY]: { state: 'ok' } }, { state: 'unknown' }],
    [{ [HOST_STATUS_KEY]: { state: 'error', at: 1 } }, { state: 'unknown' }],
    [{ [HOST_STATUS_KEY]: { state: 'odd', at: 1 } }, { state: 'unknown' }],
  ])('reads %j as %j', (items, expected) => {
    expect(readHostStatus(items)).toEqual(expected);
  });
});
