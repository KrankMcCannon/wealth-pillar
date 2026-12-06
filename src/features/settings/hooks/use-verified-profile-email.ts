'use client';

import { useState } from 'react';
import { useReverification, useUser } from '@clerk/nextjs';

type EmailAddress = NonNullable<ReturnType<typeof useUser>['user']>['emailAddresses'][number];

export class ProfileEmailPromotionError extends Error {
  constructor(cause?: unknown) {
    super('Could not confirm primary email', { cause });
    this.name = 'ProfileEmailPromotionError';
  }
}

export function useVerifiedProfileEmail() {
  const { user } = useUser();
  const [pendingAddress, setPending] = useState<{ owner: string; address: EmailAddress } | null>(
    null
  );
  const [verifiedAddress, setVerifiedAddress] = useState<{
    owner: string;
    address: EmailAddress;
  } | null>(null);
  const pending = pendingAddress?.owner === user?.id ? pendingAddress?.address : null;
  const primaryEmail = user?.emailAddresses
    .find(
      (address) =>
        address.id === user.primaryEmailAddressId && address.verification.status === 'verified'
    )
    ?.emailAddress.toLowerCase();
  const createEmail = useReverification((email: string) => user!.createEmailAddress({ email }));
  const makePrimary = useReverification((id: string) =>
    user!.update({ primaryEmailAddressId: id })
  );

  async function verifyEmail(email: string, code: string): Promise<boolean> {
    if (!user) throw new Error('Not authenticated');
    const normalized = email.toLowerCase();
    const matches = (entry: EmailAddress | null | undefined) =>
      entry?.emailAddress.toLowerCase() === normalized;
    const verified = verifiedAddress?.owner === user.id ? verifiedAddress?.address : null;
    let address =
      verified && matches(verified) ? verified : user.emailAddresses.find((item) => matches(item));
    if (!address && pending && matches(pending)) address = pending;
    if (address?.verification.status !== 'verified') {
      if (!pending || !matches(pending)) {
        address ??= await createEmail(email);
        if (!address) throw new Error('Email verification was cancelled');
        await address.prepareVerification({ strategy: 'email_code' });
        setPending({ owner: user.id, address });
        return false;
      }
      if (!code.trim()) return false;
      address = await pending.attemptVerification({ code: code.trim() });
      if (address.verification.status !== 'verified')
        throw new Error('Email verification incomplete');
      setVerifiedAddress({ owner: user.id, address });
      setPending(null);
    }
    if (user.primaryEmailAddressId !== address.id) {
      try {
        const updated = await makePrimary(address.id);
        if (!updated || updated.primaryEmailAddressId !== address.id) {
          throw new ProfileEmailPromotionError();
        }
      } catch (error) {
        throw new ProfileEmailPromotionError(error);
      }
    }
    setPending(null);
    return true;
  }

  return {
    resendVerification: async () => {
      if (pending) await pending.prepareVerification({ strategy: 'email_code' });
    },
    primaryEmail,
    pendingEmail: pending?.emailAddress ?? null,
    verifyEmail,
    resetVerification: () => {
      setPending(null);
      setVerifiedAddress(null);
    },
  };
}
