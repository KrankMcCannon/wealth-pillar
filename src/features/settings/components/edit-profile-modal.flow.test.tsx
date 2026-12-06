import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditProfileModal } from './edit-profile-modal';
import { updateUserProfileAction } from '@/features/settings';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.mock('@/features/settings', () => ({ updateUserProfileAction: vi.fn() }));
vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({ user: clerkUser }),
  useReverification: (callback: unknown) => callback,
}));

const address = {
  id: 'new-email',
  emailAddress: 'new@example.com',
  verification: { status: 'unverified' },
  prepareVerification: vi.fn(),
  attemptVerification: vi.fn(),
};
const clerkUser = {
  emailAddresses: [] as (typeof address)[],
  primaryEmailAddressId: 'old-email',
  createEmailAddress: vi.fn(),
  update: vi.fn(),
};
beforeEach(() => {
  vi.clearAllMocks();
  clerkUser.emailAddresses = [];
  clerkUser.primaryEmailAddressId = 'old-email';
  clerkUser.createEmailAddress.mockResolvedValue(address);
  address.attemptVerification.mockResolvedValue({
    ...address,
    verification: { status: 'verified' },
  });
  clerkUser.update.mockResolvedValue({ primaryEmailAddressId: address.id });
  vi.mocked(updateUserProfileAction).mockResolvedValue({
    data: { id: 'u1', name: 'Ivan', email: 'new@example.com' },
    error: null,
  });
});

describe('profile email verification form', () => {
  it('waits for OTP verification and Clerk promotion before saving and closing', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    render(
      <EditProfileModal
        isOpen
        onClose={close}
        userId="u1"
        currentName="Ivan"
        currentEmail="old@example.com"
      />
    );
    await user.clear(screen.getByLabelText('emailLabel'));
    await user.type(screen.getByLabelText('emailLabel'), 'new@example.com');
    await user.click(screen.getByRole('button', { name: 'saveChangesButton' }));
    await waitFor(() => expect(address.prepareVerification).toHaveBeenCalled());
    expect(updateUserProfileAction).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('verificationCodeLabel'), '123456');
    await user.click(screen.getByRole('button', { name: 'verifyAndSaveButton' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(clerkUser.update).toHaveBeenCalledWith({ primaryEmailAddressId: address.id });
    expect(updateUserProfileAction).toHaveBeenCalledWith('u1', {
      name: undefined,
      email: 'new@example.com',
    });
    expect(address.attemptVerification.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(updateUserProfileAction).mock.invocationCallOrder[0]!
    );
  });
  it('keeps verified email and retries only profile syncing after a network failure', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    vi.mocked(updateUserProfileAction).mockRejectedValueOnce(new Error('network failed'));
    render(
      <EditProfileModal
        isOpen
        onClose={close}
        userId="u1"
        currentName="Ivan"
        currentEmail="old@example.com"
      />
    );
    await user.clear(screen.getByLabelText('emailLabel'));
    await user.type(screen.getByLabelText('emailLabel'), 'new@example.com');
    await user.click(screen.getByRole('button', { name: 'saveChangesButton' }));
    await user.type(await screen.findByLabelText('verificationCodeLabel'), '123456');
    await user.click(screen.getByRole('button', { name: 'verifyAndSaveButton' }));
    expect(await screen.findByText('profileSyncFailed')).toBeInTheDocument();
    expect(screen.getByLabelText('emailLabel')).toHaveValue('new@example.com');
    expect(screen.queryByLabelText('verificationCodeLabel')).toBeNull();
    expect(close).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'retrySyncButton' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(updateUserProfileAction).toHaveBeenCalledTimes(2);
    expect(address.prepareVerification).toHaveBeenCalledTimes(1);
    expect(address.attemptVerification).toHaveBeenCalledTimes(1);
    expect(clerkUser.update).toHaveBeenCalledTimes(1);
  });

  it('keeps invalid code error on the code field and does not sync the profile', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    address.attemptVerification.mockRejectedValueOnce(new Error('invalid code'));
    render(
      <EditProfileModal
        isOpen
        onClose={close}
        userId="u1"
        currentName="Ivan"
        currentEmail="old@example.com"
      />
    );
    await user.clear(screen.getByLabelText('emailLabel'));
    await user.type(screen.getByLabelText('emailLabel'), 'new@example.com');
    await user.click(screen.getByRole('button', { name: 'saveChangesButton' }));
    await user.type(await screen.findByLabelText('verificationCodeLabel'), '123456');
    await user.click(screen.getByRole('button', { name: 'verifyAndSaveButton' }));
    expect(await screen.findByText('verificationFailed')).toBeInTheDocument();
    expect(screen.getByLabelText('verificationCodeLabel')).toHaveAttribute('aria-invalid', 'true');
    expect(updateUserProfileAction).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('can resume a verified email on reopening a profile without sending another code', async () => {
    const user = userEvent.setup();
    const close = vi.fn();
    clerkUser.primaryEmailAddressId = address.id;
    clerkUser.emailAddresses = [{ ...address, verification: { status: 'verified' } }];
    render(
      <EditProfileModal
        isOpen
        onClose={close}
        userId="u1"
        currentName="Ivan"
        currentEmail="old@example.com"
      />
    );
    await user.click(screen.getByRole('button', { name: 'resumeSyncButton' }));
    expect(screen.getByLabelText('emailLabel')).toHaveValue('new@example.com');
    await user.click(screen.getByRole('button', { name: 'retrySyncButton' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(updateUserProfileAction).toHaveBeenCalledExactlyOnceWith('u1', {
      name: undefined,
      email: 'new@example.com',
    });
    expect(address.prepareVerification).not.toHaveBeenCalled();
    expect(clerkUser.update).not.toHaveBeenCalled();
  });
});
