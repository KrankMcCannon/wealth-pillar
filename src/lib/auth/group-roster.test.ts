import { describe, expect, it, vi } from 'vitest';
import { loadGroupRoster } from './group-roster';
import type { User } from '@/lib/types';

const admin = { id: 'a', role: 'admin', group_id: 'g' } as User;
const member = { id: 'b', role: 'member', group_id: 'g' } as User;

describe('group roster', () => {
  it('only fetches for administrators', async () => {
    const fetch = vi.fn(async () => [admin, member]);
    expect(await loadGroupRoster(member, fetch)).toEqual({ status: 'self', users: [member] });
    expect(fetch).not.toHaveBeenCalled();
    expect(await loadGroupRoster(admin, fetch)).toEqual({
      status: 'available',
      users: [admin, member],
    });
  });
  it('distinguishes failure and timeout from a complete roster', async () => {
    vi.useFakeTimers();
    try {
      expect(
        await loadGroupRoster(admin, async () => {
          throw new Error('offline');
        })
      ).toEqual({
        status: 'error',
        users: [admin],
      });
      const result = loadGroupRoster(admin, () => new Promise(() => {}), 50);
      await vi.advanceTimersByTimeAsync(50);
      expect(await result).toEqual({ status: 'timeout', users: [admin] });
    } finally {
      vi.useRealTimers();
    }
  });
});
