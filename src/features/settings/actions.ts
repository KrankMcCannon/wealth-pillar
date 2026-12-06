'use server';

import { getCurrentUser } from '@/lib/auth/cached-auth';
import { syncProfileWithClerkUseCase } from '@/server/use-cases/users/sync-profile-with-clerk.use-case';
import { updateTag } from 'next/cache';
import { CACHE_TAGS } from '@/lib/cache/config';
import { updateUserPreferencesUseCase } from '@/server/use-cases/users/update-user-preferences.use-case';
import { createGroupInvitationUseCase } from '@/server/use-cases/groups/group-invitations.use-cases';
import { GroupInvitationsRepository } from '@/server/repositories/group-invitations.repository';
import { isValidEmail } from '@/lib/utils/validation-utils';
import { updateGroupUseCase } from '@/server/use-cases/groups/groups.use-cases';
import type { UserPreferences } from '@/lib/types';
import type { UserPreferencesUpdate } from '@/lib/types';
import type { ServiceResult } from '@/lib/types/service-result';
import type { User } from '@/lib/types';

/** Members may update self only. */
function assertSelfOrDenied(currentUser: User, targetUserId: string): string | null {
  if (currentUser.id !== targetUserId) {
    return 'Permission denied';
  }
  return null;
}

/**
 * Updates user profile (name and/or email)
 * Server action for EditProfileModal
 */
export async function updateUserProfileAction(
  userId: string,
  updates: { name?: string | undefined; email?: string | undefined }
): Promise<ServiceResult<{ id: string; name: string; email: string }>> {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return { data: null, error: 'Not authenticated' };
    }

    const permissionError = assertSelfOrDenied(currentUser, userId);
    if (permissionError) {
      return { data: null, error: permissionError };
    }

    if (!userId || userId.trim() === '') {
      return {
        data: null,
        error: 'User ID is required',
      };
    }

    if (!updates || Object.keys(updates).length === 0) {
      return {
        data: null,
        error: 'At least one field must be provided',
      };
    }

    const data = await syncProfileWithClerkUseCase(currentUser, updates);
    updateTag(CACHE_TAGS.USERS);
    updateTag(CACHE_TAGS.USER(userId));
    if (currentUser.clerk_id) updateTag(CACHE_TAGS.USER_BY_CLERK(currentUser.clerk_id));

    return {
      data: {
        id: data.id,
        name: data.name ?? '',
        email: data.email ?? '',
      },
      error: null,
    };
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error.message : 'Failed to update profile',
    };
  }
}

/**
 * Updates user preferences (currency, language, timezone, notifications)
 */
export async function updateUserPreferencesAction(
  userId: string,
  updates: UserPreferencesUpdate
): Promise<ServiceResult<UserPreferences>> {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return { data: null, error: 'Not authenticated' };
    }

    const permissionError = assertSelfOrDenied(currentUser, userId);
    if (permissionError) {
      return { data: null, error: permissionError };
    }

    if (!userId || userId.trim() === '') {
      return {
        data: null,
        error: 'User ID is required',
      };
    }

    if (!updates || Object.keys(updates).length === 0) {
      return {
        data: null,
        error: 'At least one field must be provided',
      };
    }

    const data = await updateUserPreferencesUseCase(userId, updates);

    return {
      data: data as unknown as UserPreferences,
      error: null,
    };
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error.message : 'Failed to update preferences',
    };
  }
}

/**
 * Registers a group invitation. Does not send email.
 */
export async function sendGroupInvitationAction(
  groupId: string,
  invitedByUserId: string,
  email: string
): Promise<ServiceResult<{ status: 'pending' }>> {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return { data: null, error: 'Not authenticated' };
    }

    const isAdmin = currentUser.role === 'admin' || currentUser.role === 'superadmin';
    if (!isAdmin) {
      return { data: null, error: 'Permission denied' };
    }

    if (currentUser.id !== invitedByUserId) {
      return { data: null, error: 'Permission denied' };
    }

    if (!groupId || groupId.trim() === '') {
      return {
        data: null,
        error: 'Group ID is required',
      };
    }

    if (currentUser.group_id !== groupId) {
      return { data: null, error: 'Permission denied' };
    }

    if (!email || email.trim() === '') {
      return {
        data: null,
        error: 'Email is required',
      };
    }

    await createGroupInvitationUseCase({
      groupId,
      invitedByUserId,
      email: email.trim(),
    });

    return {
      data: { status: 'pending' },
      error: null,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'INVITATION_ALREADY_PENDING' || error.message === 'USER_ALREADY_MEMBER')
    ) {
      return { data: null, error: error.message, errorCode: error.message };
    }
    return {
      data: null,
      error: error instanceof Error ? error.message : 'Failed to create invitation',
    };
  }
}

/** Read-only reconciliation for an administrator's timed-out invitation request. */
export async function getGroupInvitationStatusAction(
  groupId: string,
  email: string
): Promise<ServiceResult<{ status: 'pending' | 'none'; expiresAt?: string }>> {
  const currentUser = await getCurrentUser();
  if (!currentUser) return { data: null, error: 'Not authenticated' };
  if (
    (currentUser.role !== 'admin' && currentUser.role !== 'superadmin') ||
    currentUser.group_id !== groupId
  )
    return { data: null, error: 'Permission denied' };
  const normalizedEmail = email.trim().toLowerCase();
  if (!isValidEmail(normalizedEmail)) return { data: null, error: 'Invalid email format' };
  try {
    const invitation = await GroupInvitationsRepository.getActivePendingByEmailAndGroup(
      normalizedEmail,
      groupId
    );
    return invitation
      ? { data: { status: 'pending', expiresAt: invitation.expires_at.toISOString() }, error: null }
      : { data: { status: 'none' }, error: null };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : 'Verification failed' };
  }
}

/**
 * Updates group name (admin only)
 */
export async function updateGroupAction(
  groupId: string,
  name: string
): Promise<ServiceResult<{ id: string; name: string }>> {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) {
      return { data: null, error: 'Not authenticated' };
    }

    const isAdmin = currentUser.role === 'admin' || currentUser.role === 'superadmin';
    if (!isAdmin) {
      return { data: null, error: 'Permission denied' };
    }

    if (!groupId || groupId.trim() === '') {
      return { data: null, error: 'Group ID is required' };
    }

    if (currentUser.group_id !== groupId) {
      return { data: null, error: 'Permission denied' };
    }

    if (!name || name.trim() === '') {
      return { data: null, error: 'Group name is required' };
    }

    const data = await updateGroupUseCase(groupId, { name: name.trim() });

    return {
      data: {
        id: data.id,
        name: data.name ?? '',
      },
      error: null,
    };
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error ? error.message : 'Failed to update group',
    };
  }
}
