import { describe, expect, it } from 'vitest';
import { PENDING_NAVIGATION_TIMEOUT_MS, PendingTabs } from '../../src/background/pendingTabs.ts';
import { FakeScheduler } from './fakes.ts';

describe('PendingTabs', () => {
  it('returns the source tab once and forgets the entry', () => {
    const scheduler = new FakeScheduler();
    const pending = new PendingTabs(scheduler.schedule);

    pending.add(7, 1);

    expect(pending.size).toBe(1);
    expect(pending.take(7)).toBe(1);
    expect(pending.take(7)).toBeNull();
    expect(pending.size).toBe(0);
    expect(scheduler.activeTimers).toBe(0);
  });

  it('returns null for unknown tabs', () => {
    expect(new PendingTabs(new FakeScheduler().schedule).take(3)).toBeNull();
  });

  it('forgets entries after the timeout', () => {
    const scheduler = new FakeScheduler();
    const pending = new PendingTabs(scheduler.schedule);

    pending.add(7, 1);
    scheduler.advance(PENDING_NAVIGATION_TIMEOUT_MS - 1);
    expect(pending.size).toBe(1);
    scheduler.advance(1);

    expect(pending.take(7)).toBeNull();
  });

  it('restarts the timeout when a tab is added again', () => {
    const scheduler = new FakeScheduler();
    const pending = new PendingTabs(scheduler.schedule, 100);

    pending.add(7, 1);
    scheduler.advance(60);
    pending.add(7, 2);
    scheduler.advance(60);

    expect(scheduler.activeTimers).toBe(1);
    expect(pending.take(7)).toBe(2);
  });
});
