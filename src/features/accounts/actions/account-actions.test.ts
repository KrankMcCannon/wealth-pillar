import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createAccountAction,
  updateAccountAction,
  deleteAccountAction,
  recalculateAccountBalanceAction,
} from './account-actions';
import { getCurrentUser } from '@/lib/auth/cached-auth';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { UsersRepository } from '@/server/repositories/users.repository';
import {
  createAccountUseCase,
  updateAccountUseCase,
  deleteAccountUseCase,
  recalculateAccountBalanceUseCase,
} from '@/server/use-cases/accounts/account.use-cases';
import type { Account, User } from '@/lib/types';

vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock('@/lib/auth/cached-auth', () => ({ getCurrentUser: vi.fn() }));
vi.mock('@/lib/server-action/run-durable-action', () => ({
  runDurableAction: (_kind: string, _payload: unknown, _id: unknown, work: () => unknown) => work(),
}));
vi.mock('@/server/repositories/db-executor', async () => {
  const { transactionContext } = await import('@/server/db/transaction-context');
  return {
    financialTransaction: (work: (tx: object) => unknown) => {
      const executor = { execute: vi.fn() };
      return transactionContext.run({ executor: executor as never, afterCommit: new Map() }, () =>
        work(executor)
      );
    },
  };
});
vi.mock('@/server/repositories/accounts.repository', () => ({
  AccountsRepository: { findByIdForUpdate: vi.fn(), managerIds: vi.fn() },
}));
vi.mock('@/server/repositories/users.repository', () => ({
  UsersRepository: { findByIds: vi.fn(), lockById: vi.fn() },
}));
vi.mock('@/server/use-cases/accounts/account.use-cases', () => ({
  createAccountUseCase: vi.fn(),
  updateAccountUseCase: vi.fn(),
  deleteAccountUseCase: vi.fn(),
  recalculateAccountBalanceUseCase: vi.fn(),
}));
const member = { id: 'm1', role: 'member', group_id: 'g1' } as User;
const account = { id: 'a1', group_id: 'g1', user_ids: ['m1', 'm2'], balance: 0 } as Account;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCurrentUser).mockResolvedValue(member);
  vi.mocked(UsersRepository.lockById).mockResolvedValue({ ...member, deleted_at: null } as never);
  vi.mocked(AccountsRepository.findByIdForUpdate).mockResolvedValue(account);
  vi.mocked(AccountsRepository.managerIds).mockResolvedValue(['m2']);
  vi.mocked(UsersRepository.findByIds).mockResolvedValue([
    { id: 'm1', group_id: 'g1' },
    { id: 'm2', group_id: 'g1' },
  ] as never);
});

describe('account management', () => {
  it('does not grant management through visibility', async () => {
    expect((await updateAccountAction('a1', { name: 'changed' })).error).toBe(
      'errors.noPermissionUpdate'
    );
    expect((await deleteAccountAction('a1')).error).toBe('errors.noPermissionDelete');
    expect((await recalculateAccountBalanceAction('a1')).error).toBe('errors.noPermissionUpdate');
    expect(updateAccountUseCase).not.toHaveBeenCalled();
    expect(deleteAccountUseCase).not.toHaveBeenCalled();
    expect(recalculateAccountBalanceUseCase).not.toHaveBeenCalled();
  });
  it('allows an explicit manager and removes revoked managers', async () => {
    vi.mocked(AccountsRepository.managerIds).mockResolvedValue(['m1', 'm2']);
    vi.mocked(updateAccountUseCase).mockResolvedValue(account);
    expect((await updateAccountAction('a1', { user_ids: ['m1'] })).error).toBeNull();
    expect(updateAccountUseCase).toHaveBeenCalledWith('a1', { user_ids: ['m1'] }, ['m1']);
  });
  it('allows only an admin to recover an unassigned account', async () => {
    vi.mocked(AccountsRepository.managerIds).mockResolvedValue([]);
    expect((await updateAccountAction('a1', { user_ids: ['m1'] })).error).toBe(
      'errors.noPermissionUpdate'
    );
    vi.mocked(getCurrentUser).mockResolvedValue({ ...member, role: 'admin' });
    vi.mocked(UsersRepository.lockById).mockResolvedValue({
      ...member,
      role: 'admin',
      deleted_at: null,
    } as never);
    vi.mocked(updateAccountUseCase).mockResolvedValue(account);
    expect(
      (await updateAccountAction('a1', { recoveryManagerId: 'm1', name: 'Changed' })).error
    ).toBe('errors.noPermissionUpdate');
    expect((await updateAccountAction('a1', { recoveryManagerId: 'm1' })).error).toBeNull();
  });
  it('rejects another group even for administrators', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ ...member, role: 'admin' });
    vi.mocked(UsersRepository.lockById).mockResolvedValue({
      ...member,
      role: 'admin',
      deleted_at: null,
    } as never);
    vi.mocked(AccountsRepository.findByIdForUpdate).mockResolvedValue({
      ...account,
      group_id: 'g2',
    });
    expect((await deleteAccountAction('a1')).error).toBe('errors.noPermissionDelete');
  });
  it('rejects owners outside the group on creation', async () => {
    vi.mocked(UsersRepository.findByIds).mockResolvedValue([{ id: 'm1', group_id: 'g2' }] as never);
    expect(
      (await createAccountAction({ name: 'Main', type: 'cash', user_ids: ['m1'], group_id: 'g1' }))
        .error
    ).toBe('Permesso negato');
    expect(createAccountUseCase).not.toHaveBeenCalled();
  });
});
