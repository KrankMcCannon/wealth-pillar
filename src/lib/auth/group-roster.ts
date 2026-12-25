import { cache } from 'react';
import { getCurrentUser, getGroupUsers } from './cached-auth';
import { isAdmin, getSelectableUsers } from '@/lib/utils/permissions';
import type { User } from '@/lib/types';

export type GroupRoster = {
  status: 'available' | 'self' | 'timeout' | 'error';
  users: User[];
};

export async function loadGroupRoster(
  user: User,
  fetchUsers: () => Promise<User[]>,
  timeoutMs = 1500
): Promise<GroupRoster> {
  if (!user.group_id || !isAdmin(user)) return { status: 'self', users: [user] };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      fetchUsers().then((users) => ({ status: 'available' as const, users })),
      new Promise<{ status: 'timeout'; users: User[] }>((resolve) => {
        timer = setTimeout(() => resolve({ status: 'timeout', users: [user] }), timeoutMs);
      }),
    ]);
    return { ...result, users: getSelectableUsers(user, result.users) };
  } catch {
    return { status: 'error', users: [user] };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const getPageGroupRoster = cache(async (): Promise<GroupRoster> => {
  const user = await getCurrentUser();
  if (!user) throw new Error('Authentication required');
  return loadGroupRoster(user, getGroupUsers);
});
