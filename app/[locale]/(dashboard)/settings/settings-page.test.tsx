import { describe, expect, it, vi } from 'vitest';
import SettingsPage from './page';

const prefs = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/lib/auth/page-auth', () => ({
  requireUserAuth: vi.fn(async () => ({ currentUser: { id: 'test-user', group_id: null } })),
}));
vi.mock('@/server/use-cases/users/get-user-preferences.use-case', () => ({
  getUserPreferencesUseCase: prefs.read,
}));
vi.mock('@/server/use-cases/groups/groups.use-cases', () => ({
  getGroupByIdUseCase: vi.fn(),
}));
vi.mock('./settings-content', () => ({ default: () => null }));

describe('settings preference availability', () => {
  it('passes unavailable on deadline and the real preferences on the next read', async () => {
    vi.useFakeTimers();
    try {
      prefs.read.mockReturnValueOnce(new Promise(() => {}));
      const params = Promise.resolve({ locale: 'en' });
      const firstRead = SettingsPage({ params });
      await vi.advanceTimersByTimeAsync(2500);
      expect((await firstRead).props.initialPreferences).toBeNull();

      const saved = { currency: 'GBP', language: 'en-GB', timezone: 'Europe/London' };
      prefs.read.mockResolvedValueOnce(saved);
      expect((await SettingsPage({ params })).props.initialPreferences).toEqual(saved);
    } finally {
      vi.useRealTimers();
    }
  });
});
