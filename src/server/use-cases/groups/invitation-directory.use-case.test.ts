import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GroupInvitationsRepository } from '@/server/repositories/group-invitations.repository';
import { loadInvitationDirectory, parseInvitationCursor } from './invitation-directory.use-case';

vi.mock('@/server/repositories/group-invitations.repository', () => ({
  GroupInvitationsRepository: { listActivePreviews: vi.fn() },
}));

const read = vi.mocked(GroupInvitationsRepository.listActivePreviews);
const viewer = { group_id: 'group-one', role: 'admin' } as const;
const expiry = new Date('2026-12-10T12:00:00Z');
const cursor = '6b1871ae-17f0-49a6-adbb-1f679cccecac';

describe('invitation directory', () => {
  beforeEach(() => read.mockReset());

  it('never queries when the viewer is not an administrator of a group', async () => {
    await expect(loadInvitationDirectory({ ...viewer, role: 'member' }, cursor)).rejects.toThrow(
      'INVITATION_DIRECTORY_FORBIDDEN'
    );
    await expect(loadInvitationDirectory({ ...viewer, group_id: null }, cursor)).rejects.toThrow(
      'INVITATION_DIRECTORY_FORBIDDEN'
    );
    expect(read).not.toHaveBeenCalled();
  });

  it('bounds reads and returns only projected fields from the authenticated group', async () => {
    read.mockResolvedValue(
      Array.from({ length: 26 }, (_, i) => ({
        id: String(i),
        email: `test-${i}@example.test`,
        expiresAt: expiry,
        invitation_token: 'omit',
      }))
    );
    const result = await loadInvitationDirectory(viewer, cursor, expiry);
    expect(read).toHaveBeenCalledWith('group-one', cursor, 26, expiry);
    expect(result.invitations).toHaveLength(25);
    expect(result.invitations[0]).toEqual({
      id: '0',
      email: 'test-0@example.test',
      expiresAt: '2026-12-10T12:00:00.000Z',
    });
    expect(result.next).toBe('24');
  });

  it('does not present read failure as an empty list', async () => {
    read.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'));
    await expect(loadInvitationDirectory(viewer, undefined)).resolves.toEqual({
      invitations: [],
      next: null,
    });
    await expect(loadInvitationDirectory(viewer, undefined)).rejects.toThrow('offline');
  });

  it('accepts a single well-formed directory cursor', () => {
    expect(parseInvitationCursor(cursor)).toBe(cursor);
    expect(parseInvitationCursor(['first', 'second'])).toBeUndefined();
    expect(parseInvitationCursor('not-a-uuid')).toBeUndefined();
  });
});
