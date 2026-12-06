import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberTransfersContent } from './member-transfers-content';

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  run: vi.fn(),
  replay: vi.fn(),
  verifyRegistered: vi.fn(),
  verifyByPayload: vi.fn(),
  refresh: vi.fn(),
  send: vi.fn(),
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'it',
  useTranslations: () => (key: string) => key,
}));
vi.mock('@/i18n/routing', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock('@/hooks/use-page-header', () => ({ usePageHeader: vi.fn() }));
vi.mock('@/features/transactions/actions/member-transfer-actions', () => ({
  sendToMemberAction: mocks.send,
  changeMemberTransferDestinationAction: vi.fn(),
}));
vi.mock('@/lib/utils/pending-financial-operations', () => ({
  findPendingFinancialSlot: mocks.find,
  runPendingFinancialOperation: mocks.run,
  verifyRegisteredFinancialOperation: mocks.verifyRegistered,
  verifyPendingFinancialOperation: mocks.verifyByPayload,
  replayPendingFinancialOperation: mocks.replay,
  PendingFinancialSlotOccupiedError: class extends Error {
    constructor(readonly operation: { id: string; key: string; kind: string }) {
      super();
    }
  },
}));

const options = {
  accounts: [{ id: 'my-account', name: 'Cash' }],
  recipients: [{ id: 'recipient', name: 'Peer' }],
  receivingAccountId: null,
};
const slot = { id: 'pending-id', key: 'scope:digest', kind: 'sendToMemberAction' };
const receipt = {
  data: { transactionId: 'ledger-row', amount: '12.30', date: '2026-12-06' },
  error: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.find.mockResolvedValue(undefined);
});

async function fill() {
  const ui = userEvent.setup();
  await ui.selectOptions(screen.getByLabelText('recipient'), 'recipient');
  await ui.selectOptions(screen.getByLabelText('source'), 'my-account');
  await ui.type(screen.getByLabelText('amount'), '12,30');
  await ui.click(screen.getByRole('button', { name: /^(review|verifyOrRetry)$/ }));
  return ui;
}

describe('member transfer recovery', () => {
  it('lets the user review a transfer only after the registry read succeeds', async () => {
    mocks.find.mockRejectedValueOnce(new Error('blocked'));
    render(<MemberTransfersContent options={options} scope="group:member" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('registryUnavailable');
    const review = screen.getByRole('button', { name: 'review' });
    expect(review).toBeDisabled();
    fireEvent.submit(review.closest('form')!);
    expect(screen.queryByRole('heading', { name: 'confirmTitle' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'retryRegistry' }));
    await waitFor(() => expect(review).toBeEnabled());
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it('uses the single acquired ID, displays an authoritative receipt and refreshes', async () => {
    mocks.send.mockResolvedValue(receipt);
    mocks.refresh.mockImplementationOnce(() => {
      throw new Error('read failed');
    });
    mocks.run.mockImplementation(async (_scope, _type, _args, execute, acquire) => {
      acquire('new-operation');
      return execute('new-operation');
    });
    render(<MemberTransfersContent options={options} scope="group:member" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'review' })).toBeEnabled());
    const ui = await fill();
    expect(screen.getByRole('heading', { name: 'confirmTitle' })).toHaveFocus();
    expect(screen.getByText('Peer')).toBeInTheDocument();
    await ui.click(screen.getByRole('button', { name: 'confirm' }));
    expect(await screen.findByText('recorded')).toBeInTheDocument();
    expect(mocks.send).toHaveBeenCalledExactlyOnceWith(
      { sourceAccountId: 'my-account', recipientId: 'recipient', amount: '12.30' },
      'new-operation'
    );
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it('checks a restored pending ID without sending; verification failure leaves the operation pending', async () => {
    mocks.find.mockResolvedValue(slot);
    mocks.verifyRegistered
      .mockResolvedValueOnce({ status: 'verification_failed' })
      .mockResolvedValueOnce({ status: 'committed', result: receipt });
    render(<MemberTransfersContent options={options} scope="group:member" />);
    const verify = await screen.findByRole('button', { name: 'verify' });
    const ui = userEvent.setup();
    await ui.click(verify);
    expect(await screen.findByText('verificationFailed')).toBeInTheDocument();
    await ui.click(verify);
    expect(await screen.findByText('recorded')).toBeInTheDocument();
    expect(mocks.verifyRegistered).toHaveBeenNthCalledWith(2, slot);
    expect(mocks.run).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('replays a restored pending transfer with its original ID, rejecting a payload mismatch', async () => {
    mocks.find.mockResolvedValue(slot);
    mocks.replay.mockResolvedValue({
      data: null,
      error: 'RECOVERY_PAYLOAD_MISMATCH',
      errorCode: 'RECOVERY_PAYLOAD_MISMATCH',
    });
    render(<MemberTransfersContent options={options} scope="group:member" />);
    await screen.findByRole('button', { name: 'verifyOrRetry' });
    const ui = await fill();
    await ui.click(screen.getByRole('button', { name: 'retrySame' }));
    expect(await screen.findByText('anotherPending')).toBeInTheDocument();
    expect(mocks.replay).toHaveBeenCalledWith(
      'group:member',
      'sendToMemberAction',
      [{ recipientId: 'recipient', sourceAccountId: 'my-account', amount: '12.30' }],
      slot.id,
      expect.any(Function),
      slot.key
    );
    expect(mocks.run).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
