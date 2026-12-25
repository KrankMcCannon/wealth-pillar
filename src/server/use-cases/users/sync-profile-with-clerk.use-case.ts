import { clerkClient } from '@clerk/nextjs/server';
import { z } from 'zod';
import type { User } from '@/lib/types';
import {
  ensureClerkIdentityStubUseCase,
  getUserByClerkIdUseCase,
  updateUserProfileUseCase,
} from './user.use-cases';
import { withClerkIdentityLock } from './clerk-identity-lock';

const updatesSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
});

function verifiedPrimary(
  identity: Awaited<ReturnType<Awaited<ReturnType<typeof clerkClient>>['users']['getUser']>>
) {
  return identity.emailAddresses.find(
    (email) =>
      email.id === identity.primaryEmailAddressId && email.verification?.status === 'verified'
  );
}

async function applyIdentity(
  identity: Awaited<ReturnType<Awaited<ReturnType<typeof clerkClient>>['users']['getUser']>>,
  create: boolean
) {
  const primary = verifiedPrimary(identity);
  if (!primary) return null;
  const existing = await getUserByClerkIdUseCase(identity.id);
  const name =
    [identity.firstName, identity.lastName].filter(Boolean).join(' ').trim() ||
    existing?.name ||
    primary.emailAddress;
  const email = primary.emailAddress.trim().toLowerCase();
  if (existing) return updateUserProfileUseCase(existing.id, { name, email });
  return create ? ensureClerkIdentityStubUseCase({ clerkId: identity.id, name, email }) : null;
}

export function syncClerkIdentityUseCase(clerkId: string, create: boolean) {
  return withClerkIdentityLock(clerkId, async () => {
    const client = await clerkClient();
    const identity = await client.users.getUser(clerkId);
    return applyIdentity(identity, create);
  });
}

/** Clerk owns identity. Settings and webhook writes use the same serialized projection. */
export async function syncProfileWithClerkUseCase(
  user: User,
  input: { name?: string | undefined; email?: string | undefined }
) {
  const updates = updatesSchema.parse(input);
  if (!user.clerk_id) throw new Error('Clerk identity not found');
  const clerkId = user.clerk_id;
  const result = await withClerkIdentityLock(clerkId, async () => {
    const client = await clerkClient();
    let identity = await client.users.getUser(clerkId);
    const primary = verifiedPrimary(identity);
    if (!primary) throw new Error('Verify your primary email in Clerk before saving.');
    if (updates.email !== undefined && updates.email !== primary.emailAddress.toLowerCase())
      throw new Error('Verify the new email and make it primary before saving.');
    if (updates.name !== undefined)
      identity = await client.users.updateUser(clerkId, { firstName: updates.name, lastName: '' });
    const updatedPrimary = verifiedPrimary(identity);
    if (!updatedPrimary) throw new Error('Verify your primary email in Clerk before saving.');
    return updateUserProfileUseCase(user.id, {
      name:
        [identity.firstName, identity.lastName].filter(Boolean).join(' ').trim() ||
        user.name ||
        updatedPrimary.emailAddress,
      email: updatedPrimary.emailAddress.toLowerCase(),
    });
  });
  if (!result) throw new Error('IDENTITY_RETIRED');
  return result;
}
