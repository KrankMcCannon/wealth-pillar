import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleClerkWebhook } from './clerk-webhook-handler';
import { syncClerkIdentityUseCase } from '@/server/use-cases/users/sync-profile-with-clerk.use-case';
import {
  deleteUserUseCase,
  getUserByClerkIdUseCase,
} from '@/server/use-cases/users/user.use-cases';
vi.mock('@/server/use-cases/users/sync-profile-with-clerk.use-case', () => ({
  syncClerkIdentityUseCase: vi.fn(),
}));
vi.mock('@/server/use-cases/users/clerk-identity-lock', () => ({
  withClerkIdentityLock: (_id: string, work: () => Promise<void>) => work(),
}));
vi.mock('@/server/use-cases/users/user.use-cases', () => ({
  deleteUserUseCase: vi.fn(),
  getUserByClerkIdUseCase: vi.fn(),
}));
describe('Clerk webhook', () => {
  beforeEach(() => vi.resetAllMocks());
  it('synchronizes created and updated events from current provider state', async () => {
    await handleClerkWebhook({ type: 'user.created', data: { id: 'c1' } } as never);
    await handleClerkWebhook({ type: 'user.updated', data: { id: 'c1' } } as never);
    expect(syncClerkIdentityUseCase).toHaveBeenNthCalledWith(1, 'c1', true);
    expect(syncClerkIdentityUseCase).toHaveBeenNthCalledWith(2, 'c1', false);
  });
  it('retires an existing identity and ignores a repeated deletion', async () => {
    vi.mocked(getUserByClerkIdUseCase)
      .mockResolvedValueOnce({ id: 'u1' } as never)
      .mockResolvedValueOnce(null);
    const event = { type: 'user.deleted', data: { id: 'c1' } } as never;
    await handleClerkWebhook(event);
    await handleClerkWebhook(event);
    expect(deleteUserUseCase).toHaveBeenCalledExactlyOnceWith('u1');
  });
  it('propagates processing failures for delivery retry', async () => {
    vi.mocked(syncClerkIdentityUseCase).mockRejectedValue(new Error('private'));
    await expect(
      handleClerkWebhook({ type: 'user.updated', data: { id: 'c1' } } as never)
    ).rejects.toThrow();
  });
});
