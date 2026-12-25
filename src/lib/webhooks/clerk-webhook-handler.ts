import type { WebhookEvent } from '@clerk/nextjs/server';
import { syncClerkIdentityUseCase } from '@/server/use-cases/users/sync-profile-with-clerk.use-case';
import { withClerkIdentityLock } from '@/server/use-cases/users/clerk-identity-lock';
import {
  deleteUserUseCase,
  getUserByClerkIdUseCase,
} from '@/server/use-cases/users/user.use-cases';

/** Apply current provider state under the same identity lock as Settings. */
export async function handleClerkWebhook(evt: WebhookEvent) {
  if (evt.type !== 'user.created' && evt.type !== 'user.updated' && evt.type !== 'user.deleted')
    return;
  const clerkId = evt.data.id;
  if (!clerkId) {
    console.warn(JSON.stringify({ event: 'clerk.webhook.missing_id' }));
    return;
  }
  if (evt.type === 'user.deleted') {
    await withClerkIdentityLock(clerkId, async () => {
      const user = await getUserByClerkIdUseCase(clerkId);
      if (user) await deleteUserUseCase(user.id);
    });
    return;
  }
  await syncClerkIdentityUseCase(clerkId, evt.type === 'user.created');
}
