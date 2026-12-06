import { resolveDb } from './db-executor';
import { groupInvitations } from '@/server/db/schema';
import { eq, and, gt, desc, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { readWithRetry } from '@/server/db/read-with-retry';

export class GroupInvitationsRepository {
  static async getById(id: string) {
    const records = await resolveDb()
      .select()
      .from(groupInvitations)
      .where(eq(groupInvitations.id, id));
    return records[0] || null;
  }

  static async getByToken(token: string) {
    const records = await resolveDb()
      .select()
      .from(groupInvitations)
      .where(eq(groupInvitations.invitation_token, token));
    return records[0] || null;
  }

  static async getByEmailAndGroup(email: string, groupId: string) {
    const records = await resolveDb()
      .select()
      .from(groupInvitations)
      .where(and(eq(groupInvitations.email, email), eq(groupInvitations.group_id, groupId)));
    return records[0] || null;
  }

  static async getActivePendingByEmailAndGroup(email: string, groupId: string, now = new Date()) {
    const records = await resolveDb()
      .select()
      .from(groupInvitations)
      .where(
        and(
          eq(groupInvitations.email, email),
          eq(groupInvitations.group_id, groupId),
          eq(groupInvitations.status, 'pending'),
          gt(groupInvitations.expires_at, now)
        )
      )
      .orderBy(desc(groupInvitations.created_at))
      .limit(1);
    return records[0] || null;
  }

  /** Read just the fields the directory displays. Cursors stay inside the same group. */
  static async listActivePreviews(
    groupId: string,
    before: string | undefined,
    limit: number,
    now: Date
  ) {
    const boundary = alias(groupInvitations, 'boundary');
    return readWithRetry(() => {
      const db = resolveDb();
      const comesBefore = before
        ? sql`(${groupInvitations.expires_at}, ${groupInvitations.id}) < (${db
            .select({ expiresAt: boundary.expires_at, id: boundary.id })
            .from(boundary)
            .where(and(eq(boundary.id, before), eq(boundary.group_id, groupId)))})`
        : undefined;
      return db
        .select({
          id: groupInvitations.id,
          email: groupInvitations.email,
          expiresAt: groupInvitations.expires_at,
        })
        .from(groupInvitations)
        .where(
          and(
            eq(groupInvitations.group_id, groupId),
            eq(groupInvitations.status, 'pending'),
            gt(groupInvitations.expires_at, now),
            comesBefore
          )
        )
        .orderBy(desc(groupInvitations.expires_at), desc(groupInvitations.id))
        .limit(limit);
    });
  }

  static async getByGroupId(groupId: string) {
    return resolveDb()
      .select()
      .from(groupInvitations)
      .where(eq(groupInvitations.group_id, groupId));
  }

  static async create(data: typeof groupInvitations.$inferInsert) {
    const records = await resolveDb().insert(groupInvitations).values(data).returning();
    return records[0];
  }

  static async update(id: string, data: Partial<typeof groupInvitations.$inferInsert>) {
    const records = await resolveDb()
      .update(groupInvitations)
      .set({ ...data, updated_at: new Date() })
      .where(eq(groupInvitations.id, id))
      .returning();
    return records[0];
  }

  static async delete(id: string) {
    await resolveDb().delete(groupInvitations).where(eq(groupInvitations.id, id));
  }
}
