import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  updateGroupAction,
  updateUserProfileAction,
  updateUserPreferencesAction,
  sendGroupInvitationAction,
  getGroupInvitationStatusAction,
} from './actions';

vi.mock('@/lib/auth/cached-auth', () => ({
  getCurrentUser: vi.fn(),
}));

vi.mock('@/server/use-cases/groups/groups.use-cases', () => ({
  updateGroupUseCase: vi.fn(),
}));

vi.mock('@/server/use-cases/users/user.use-cases', () => ({
  updateUserProfileUseCase: vi.fn(),
}));

vi.mock('@/server/use-cases/users/update-user-preferences.use-case', () => ({
  updateUserPreferencesUseCase: vi.fn(),
}));

vi.mock('@/server/use-cases/groups/group-invitations.use-cases', () => ({
  createGroupInvitationUseCase: vi.fn(),
}));
vi.mock('@/server/repositories/group-invitations.repository', () => ({
  GroupInvitationsRepository: { getActivePendingByEmailAndGroup: vi.fn() },
}));

import { getCurrentUser } from '@/lib/auth/cached-auth';
import { updateGroupUseCase } from '@/server/use-cases/groups/groups.use-cases';
import { updateUserProfileUseCase } from '@/server/use-cases/users/user.use-cases';
import { updateUserPreferencesUseCase } from '@/server/use-cases/users/update-user-preferences.use-case';
import { createGroupInvitationUseCase } from '@/server/use-cases/groups/group-invitations.use-cases';
import { GroupInvitationsRepository } from '@/server/repositories/group-invitations.repository';

describe('updateGroupAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects non-admin users', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: 'u1',
      group_id: 'g1',
      role: 'member',
    } as never);

    const result = await updateGroupAction('g1', 'New name');

    expect(result.error).toBe('Permission denied');
    expect(updateGroupUseCase).not.toHaveBeenCalled();
  });

  it('updates group name for admin in same group', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: 'u1',
      group_id: 'g1',
      role: 'admin',
    } as never);
    vi.mocked(updateGroupUseCase).mockResolvedValue({ id: 'g1', name: 'Famiglia Rossi' } as never);

    const result = await updateGroupAction('g1', 'Famiglia Rossi');

    expect(result.error).toBeNull();
    expect(result.data).toEqual({ id: 'g1', name: 'Famiglia Rossi' });
    expect(updateGroupUseCase).toHaveBeenCalledWith('g1', { name: 'Famiglia Rossi' });
  });
});

describe('updateUserProfileAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects updates for another user', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: 'u1',
      group_id: 'g1',
      role: 'member',
    } as never);

    const result = await updateUserProfileAction('u2', { name: 'Hacker' });

    expect(result.error).toBe('Permission denied');
    expect(updateUserProfileUseCase).not.toHaveBeenCalled();
  });
});

describe('sendGroupInvitationAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects non-admin users', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: 'u1',
      group_id: 'g1',
      role: 'member',
    } as never);

    const result = await sendGroupInvitationAction('g1', 'u1', 'invitee@example.com');

    expect(result.error).toBe('Permission denied');
    expect(createGroupInvitationUseCase).not.toHaveBeenCalled();
  });

  it('creates an invitation for a same-group admin without exposing its token', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: 'u1',
      group_id: 'g1',
      role: 'admin',
    } as never);
    vi.mocked(createGroupInvitationUseCase).mockResolvedValue({
      invitation_token: 'secret-token',
      status: 'pending',
    } as never);
    await expect(sendGroupInvitationAction('g1', 'u1', 'invitee@example.com')).resolves.toEqual({
      data: { status: 'pending' },
      error: null,
    });
    expect(createGroupInvitationUseCase).toHaveBeenCalledExactlyOnceWith({
      groupId: 'g1',
      invitedByUserId: 'u1',
      email: 'invitee@example.com',
    });
  });
});

describe('getGroupInvitationStatusAction', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requires an administrator in the requested group', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: 'u1',
      group_id: 'g1',
      role: 'member',
    } as never);
    expect((await getGroupInvitationStatusAction('g1', 'invitee@example.com')).error).toBe(
      'Permission denied'
    );
    expect(GroupInvitationsRepository.getActivePendingByEmailAndGroup).not.toHaveBeenCalled();
  });

  it('normalizes email and returns only pending state and expiry', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: 'u1',
      group_id: 'g1',
      role: 'admin',
    } as never);
    vi.mocked(GroupInvitationsRepository.getActivePendingByEmailAndGroup).mockResolvedValue({
      expires_at: new Date('2026-12-01T00:00:00.000Z'),
      invitation_token: 'secret-token',
    } as never);
    const result = await getGroupInvitationStatusAction('g1', ' INVITEE@EXAMPLE.COM ');
    expect(GroupInvitationsRepository.getActivePendingByEmailAndGroup).toHaveBeenCalledWith(
      'invitee@example.com',
      'g1'
    );
    expect(result.data).toEqual({ status: 'pending', expiresAt: '2026-12-01T00:00:00.000Z' });
    expect(JSON.stringify(result)).not.toContain('secret-token');
  });
});

describe('updateUserPreferencesAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects unauthenticated callers', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);

    const result = await updateUserPreferencesAction('u1', { currency: 'EUR' });

    expect(result.error).toBe('Not authenticated');
    expect(updateUserPreferencesUseCase).not.toHaveBeenCalled();
  });
});
