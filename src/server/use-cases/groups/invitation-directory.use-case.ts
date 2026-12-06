import { z } from 'zod';
import { isAdmin } from '@/lib/utils/permissions';
import type { User } from '@/lib/types';
import { GroupInvitationsRepository } from '@/server/repositories/group-invitations.repository';

const pageSize = 25;

export interface InvitationDirectory {
  invitations: Array<{ id: string; email: string; expiresAt: string }>;
  next: string | null;
}

export function parseInvitationCursor(value: string | string[] | undefined): string | undefined {
  const result = z.uuid().safeParse(value);
  return result.success ? result.data : undefined;
}

/** Never take a group from the URL or return invitation tokens. */
export async function loadInvitationDirectory(
  viewer: Pick<User, 'role' | 'group_id'>,
  before: string | undefined,
  now = new Date()
): Promise<InvitationDirectory> {
  const groupId = viewer.group_id;
  if (!isAdmin(viewer) || !groupId) throw new Error('INVITATION_DIRECTORY_FORBIDDEN');
  const rows = await GroupInvitationsRepository.listActivePreviews(
    groupId,
    before,
    pageSize + 1,
    now
  );
  const invitations = rows.slice(0, pageSize).map(({ id, email, expiresAt }) => ({
    id,
    email,
    expiresAt: expiresAt.toISOString(),
  }));
  return { invitations, next: rows.length > pageSize ? invitations.at(-1)!.id : null };
}
