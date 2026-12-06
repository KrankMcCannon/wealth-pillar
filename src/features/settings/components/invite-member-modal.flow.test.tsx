import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ActionTimeoutError } from '@/lib/utils/with-deadline';
import {
  getGroupInvitationStatusAction,
  sendGroupInvitationAction,
} from '@/features/settings/actions';
import { InviteMemberModal } from './invite-member-modal';

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.mock('@/features/settings/actions', () => ({
  sendGroupInvitationAction: vi.fn(),
  getGroupInvitationStatusAction: vi.fn(),
}));

beforeEach(() => vi.resetAllMocks());

async function fillInvite() {
  const close = vi.fn();
  const user = userEvent.setup();
  render(<InviteMemberModal isOpen onClose={close} groupId="g1" currentUserId="u1" />);
  const email = screen.getByLabelText('emailLabel');
  await user.type(email, 'test@example.com');
  return { close, user, email };
}

describe('invitation outcomes', () => {
  it('closes on an already-confirmed invitation without offering another send', async () => {
    vi.mocked(sendGroupInvitationAction).mockResolvedValue({
      data: null,
      error: 'INVITATION_ALREADY_PENDING',
      errorCode: 'INVITATION_ALREADY_PENDING',
    });
    const { close, user } = await fillInvite();
    await user.click(screen.getByRole('button', { name: 'sendButton' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(sendGroupInvitationAction).toHaveBeenCalledExactlyOnceWith(
      'g1',
      'u1',
      'test@example.com'
    );
  });

  it('localizes a rejected invite and retains the email without closing', async () => {
    vi.mocked(sendGroupInvitationAction).mockResolvedValue({
      data: null,
      error: 'USER_ALREADY_MEMBER',
      errorCode: 'USER_ALREADY_MEMBER',
    });
    const { close, user, email } = await fillInvite();
    await user.click(screen.getByRole('button', { name: 'sendButton' }));
    expect(await screen.findByText('memberAlreadyInGroup')).toBeInTheDocument();
    expect(email).toHaveValue('test@example.com');
    expect(close).not.toHaveBeenCalled();
  });

  it('recovers a timed-out invitation by reading status, never by resending it', async () => {
    vi.mocked(sendGroupInvitationAction).mockRejectedValueOnce(new ActionTimeoutError());
    vi.mocked(getGroupInvitationStatusAction)
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce({ data: { status: 'pending' }, error: null });
    const { close, user, email } = await fillInvite();
    await user.click(screen.getByRole('button', { name: 'sendButton' }));
    await user.click(await screen.findByRole('button', { name: 'verifyOutcomeButton' }));
    expect(await screen.findByText('verificationFailed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'sendButton' })).toBeDisabled();
    expect(email).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'verifyOutcomeButton' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(sendGroupInvitationAction).toHaveBeenCalledTimes(1);
    expect(getGroupInvitationStatusAction).toHaveBeenCalledTimes(2);
  });
});
