import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createTransactionAction,
  updateTransactionAction,
  deleteTransactionAction,
} from './transaction-actions';
import type { Transaction, User } from '@/lib/types';
import type { TransactionMutationResult } from '@/lib/types/financial-mutation';
import type { CreateTransactionInput } from '@/server/use-cases/transactions/types';

// Mock dependencies
vi.mock('@/lib/auth/cached-auth', () => ({
  getCurrentUser: vi.fn(),
}));

vi.mock('@/server/use-cases/transactions/create-transaction.use-case', () => ({
  createTransactionUseCase: vi.fn(),
}));

vi.mock('@/server/use-cases/transactions/get-transactions.use-case', () => ({
  getTransactionByIdUseCase: vi.fn(),
}));

vi.mock('@/server/use-cases/transactions/update-transaction.use-case', () => ({
  updateTransactionUseCase: vi.fn(),
}));

vi.mock('@/server/use-cases/transactions/delete-transaction.use-case', () => ({
  deleteTransactionUseCase: vi.fn(),
}));

vi.mock('@/lib/utils', () => ({
  canAccessUserData: vi.fn(),
  isMember: vi.fn(),
}));

import { getCurrentUser } from '@/lib/auth/cached-auth';
import { createTransactionUseCase } from '@/server/use-cases/transactions/create-transaction.use-case';
import { getTransactionByIdUseCase } from '@/server/use-cases/transactions/get-transactions.use-case';
import { updateTransactionUseCase } from '@/server/use-cases/transactions/update-transaction.use-case';
import { deleteTransactionUseCase } from '@/server/use-cases/transactions/delete-transaction.use-case';
import { canAccessUserData, isMember } from '@/lib/utils';
import { AccountsRepository } from '@/server/repositories/accounts.repository';
import { UsersRepository } from '@/server/repositories/users.repository';

vi.mock('@/server/repositories/accounts.repository', () => ({
  AccountsRepository: {
    findById: vi.fn(),
    findAuthorizationRows: async (ids: string[]) =>
      (await Promise.all(ids.map((id) => AccountsRepository.findById(id)))).filter(Boolean),
  },
}));
vi.mock('@/server/repositories/users.repository', () => ({
  UsersRepository: { findByIds: vi.fn() },
}));

// Factory helpers
function createMockUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    name: 'Test User',
    email: 'test@example.com',
    avatar: null,
    theme_color: null,
    budget_start_date: null,
    group_id: 'group-1',
    role: 'admin',
    clerk_id: 'clerk-1',
    default_account_id: null,
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

function createMockTransaction(overrides: Partial<Transaction> = {}): TransactionMutationResult {
  return {
    accountBalances: { 'account-1': 900 },
    id: 'tx-1',
    description: 'Test Transaction',
    amount: 100,
    type: 'expense',
    category: 'food',
    date: '2024-01-15',
    user_id: 'user-1',
    account_id: 'account-1',
    to_account_id: null,
    frequency: 'once',
    recurring_series_id: null,
    group_id: 'group-1',
    created_at: '2024-01-01T00:00:00Z',
    updated_at: '2024-01-01T00:00:00Z',
    ...overrides,
  };
}

function createMockInput(overrides: Partial<CreateTransactionInput> = {}): CreateTransactionInput {
  return {
    description: 'New Transaction',
    amount: 100,
    type: 'expense',
    category: 'food',
    date: '2024-01-15',
    user_id: 'user-1',
    account_id: 'account-1',
    group_id: 'group-1',
    ...overrides,
  };
}

const repoScope = { groupId: 'group-1' };

describe('transaction-actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(canAccessUserData).mockReturnValue(true);
    vi.mocked(isMember).mockReturnValue(false);
    vi.mocked(AccountsRepository.findById).mockResolvedValue({
      id: 'account-1',
      group_id: 'group-1',
      user_ids: ['user-1'],
    } as Awaited<ReturnType<typeof AccountsRepository.findById>>);
    vi.mocked(UsersRepository.findByIds).mockImplementation(async (ids) =>
      ids.map((id) => ({ id, group_id: 'group-1' }))
    );
  });

  describe('group and account authorization', () => {
    beforeEach(() => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(createMockTransaction());
    });

    it('rejects creating a transaction in another group, even for an admin', async () => {
      expect((await createTransactionAction(createMockInput({ group_id: 'foreign' }))).error).toBe(
        'Permesso negato'
      );
      expect(createTransactionUseCase).not.toHaveBeenCalled();
    });

    it.each(['account_id', 'to_account_id'] as const)('rejects a foreign %s', async (field) => {
      vi.mocked(AccountsRepository.findById).mockImplementation(
        async (id) =>
          ({
            id,
            group_id: id === 'foreign' ? 'other-group' : 'group-1',
            user_ids: ['user-1'],
          }) as Awaited<ReturnType<typeof AccountsRepository.findById>>
      );
      const result = await createTransactionAction(
        createMockInput({ type: 'transfer', to_account_id: 'account-2', [field]: 'foreign' })
      );
      expect(result.error).toBe('Permesso negato');
      expect(createTransactionUseCase).not.toHaveBeenCalled();
    });

    it('restricts admin reassignment to users in the authenticated group', async () => {
      vi.mocked(UsersRepository.findByIds).mockResolvedValue([
        { id: 'user-2', group_id: 'foreign' },
      ] as Awaited<ReturnType<typeof UsersRepository.findByIds>>);
      expect((await updateTransactionAction('tx-1', { user_id: 'user-2' })).error).toBe(
        'Permesso negato'
      );
      expect(updateTransactionUseCase).not.toHaveBeenCalled();
    });

    it('rejects moving a transaction to another group', async () => {
      expect((await updateTransactionAction('tx-1', { group_id: 'foreign' })).error).toBe(
        'Permesso negato'
      );
      expect(updateTransactionUseCase).not.toHaveBeenCalled();
    });

    it('checks replacement accounts when updating', async () => {
      vi.mocked(AccountsRepository.findById).mockResolvedValue(null);
      expect((await updateTransactionAction('tx-1', { account_id: 'missing' })).error).toBe(
        'Permesso negato'
      );
      expect(updateTransactionUseCase).not.toHaveBeenCalled();
    });

    it('does not let members use another member’s private account', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser({ role: 'member' }));
      vi.mocked(AccountsRepository.findById).mockResolvedValue({
        group_id: 'group-1',
        user_ids: ['user-2'],
      } as Awaited<ReturnType<typeof AccountsRepository.findById>>);
      expect((await createTransactionAction(createMockInput())).error).toBe('Permesso negato');
      expect(createTransactionUseCase).not.toHaveBeenCalled();
    });

    it('allows members to record transactions on their shared accounts', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser({ role: 'member' }));
      vi.mocked(createTransactionUseCase).mockResolvedValue(createMockTransaction());
      expect((await createTransactionAction(createMockInput())).error).toBeNull();
    });

    it('carries member ownership scope into the actual update and deletion', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser({ role: 'member' }));
      vi.mocked(updateTransactionUseCase).mockResolvedValue(createMockTransaction());
      const scope = { groupId: 'group-1', userId: 'user-1' };
      expect((await updateTransactionAction('tx-1', { amount: 20 })).error).toBeNull();
      expect(updateTransactionUseCase).toHaveBeenCalledWith('tx-1', { amount: 20 }, scope);
      expect((await deleteTransactionAction('tx-1')).error).toBeNull();
      expect(deleteTransactionUseCase).toHaveBeenCalledWith('tx-1', scope);
    });

    it('fails closed when the authenticated user has no group', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser({ group_id: null }));
      expect((await updateTransactionAction('tx-1', { amount: 10 })).error).toBe(
        'Gruppo non trovato'
      );
      expect((await deleteTransactionAction('tx-1')).error).toBe('Gruppo non trovato');
      expect(getTransactionByIdUseCase).not.toHaveBeenCalled();
    });
  });

  describe('createTransactionAction', () => {
    it('should return error when user is not authenticated', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(null);

      const result = await createTransactionAction(createMockInput());

      expect(result).toEqual({ data: null, error: 'Non autenticato' });
      expect(createTransactionUseCase).not.toHaveBeenCalled();
    });

    it('should return error when member tries to create transaction for another user', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser({ id: 'user-1', role: 'member' }));
      vi.mocked(isMember).mockReturnValue(true);

      const result = await createTransactionAction(createMockInput({ user_id: 'user-2' }));

      expect(result).toEqual({ data: null, error: 'Permesso negato' });
    });

    it('should return error when user_id is not provided', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());

      const result = await createTransactionAction(createMockInput({ user_id: null }));

      expect(result).toEqual({ data: null, error: 'User ID richiesto' });
    });

    it('should return error when user cannot access target user data', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser({ id: 'user-1', role: 'member' }));
      vi.mocked(isMember).mockReturnValue(true);

      const result = await createTransactionAction(createMockInput({ user_id: 'user-2' }));

      expect(result).toEqual({ data: null, error: 'Permesso negato' });
    });

    it('should create transaction successfully', async () => {
      const mockUser = createMockUser();
      const mockTransaction = createMockTransaction();
      const input = createMockInput();

      vi.mocked(getCurrentUser).mockResolvedValue(mockUser);
      vi.mocked(createTransactionUseCase).mockResolvedValue(mockTransaction);

      const result = await createTransactionAction(input);

      expect(result).toEqual({ data: mockTransaction, error: null });
      expect(createTransactionUseCase).toHaveBeenCalledWith(input);
    });

    it('should return null data when service returns null', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(createTransactionUseCase).mockResolvedValue(
        null as unknown as TransactionMutationResult
      );

      const result = await createTransactionAction(createMockInput());

      expect(result).toEqual({ data: null, error: null });
    });

    it('should handle service errors gracefully', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(createTransactionUseCase).mockRejectedValue(new Error('Database error'));

      const result = await createTransactionAction(createMockInput());

      expect(result).toEqual({ data: null, error: 'Database error' });
    });

    it('should handle non-Error exceptions with fallback message', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(createTransactionUseCase).mockRejectedValue('string error');

      const result = await createTransactionAction(createMockInput());

      expect(result).toEqual({ data: null, error: 'Failed to create transaction' });
    });
  });

  describe('updateTransactionAction', () => {
    it('should return error when user is not authenticated', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(null);

      const result = await updateTransactionAction('tx-1', { description: 'Updated' });

      expect(result).toEqual({
        data: null,
        error: 'Non autenticato. Effettua il login per continuare.',
      });
    });

    it('should return error when transaction is not found', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(
        null as unknown as TransactionMutationResult
      );

      const result = await updateTransactionAction('tx-nonexistent', { description: 'Updated' });

      expect(result).toEqual({ data: null, error: 'Movimento non trovato' });
    });

    it('should return error when transaction has no user_id', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(
        createMockTransaction({ user_id: null })
      );

      const result = await updateTransactionAction('tx-1', { description: 'Updated' });

      expect(result).toEqual({
        data: null,
        error: 'Il movimento non ha un utente assegnato',
      });
    });

    it('should return error when user cannot access existing transaction', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser({ id: 'user-1', role: 'member' }));
      vi.mocked(isMember).mockReturnValue(true);
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(
        createMockTransaction({ user_id: 'user-2' })
      );

      const result = await updateTransactionAction('tx-1', { description: 'Updated' });

      expect(result).toEqual({ data: null, error: 'Permesso negato' });
    });

    it('should return error when member tries to reassign transaction to another user', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser({ id: 'user-1', role: 'member' }));
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(
        createMockTransaction({ user_id: 'user-1' })
      );
      vi.mocked(isMember).mockReturnValue(true);

      const result = await updateTransactionAction('tx-1', { user_id: 'user-2' });

      expect(result).toEqual({
        data: null,
        error: 'Non puoi assegnare il movimento a un altro utente',
      });
    });

    it('should allow admin to reassign transaction to accessible user', async () => {
      const mockUser = createMockUser({ id: 'admin-1', role: 'admin' });
      const existingTx = createMockTransaction({ user_id: 'user-1' });
      const updatedTx = createMockTransaction({ user_id: 'user-2' });

      vi.mocked(getCurrentUser).mockResolvedValue(mockUser);
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(existingTx);
      vi.mocked(updateTransactionUseCase).mockResolvedValue(updatedTx);
      vi.mocked(isMember).mockReturnValue(false);

      const result = await updateTransactionAction('tx-1', { user_id: 'user-2' });

      expect(result).toEqual({ data: updatedTx, error: null });
      expect(updateTransactionUseCase).toHaveBeenCalledWith(
        'tx-1',
        { user_id: 'user-2' },
        repoScope
      );
      expect(getTransactionByIdUseCase).toHaveBeenCalledWith('tx-1', repoScope);
    });

    it('should update transaction successfully', async () => {
      const mockUser = createMockUser();
      const existingTx = createMockTransaction();
      const updatedTx = createMockTransaction({ description: 'Updated' });

      vi.mocked(getCurrentUser).mockResolvedValue(mockUser);
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(existingTx);
      vi.mocked(updateTransactionUseCase).mockResolvedValue(updatedTx);

      const result = await updateTransactionAction('tx-1', { description: 'Updated' });

      expect(result).toEqual({ data: updatedTx, error: null });
      expect(updateTransactionUseCase).toHaveBeenCalledWith(
        'tx-1',
        { description: 'Updated' },
        repoScope
      );
    });

    it('should handle service errors gracefully', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(createMockTransaction());
      vi.mocked(updateTransactionUseCase).mockRejectedValue(new Error('Update failed'));

      const result = await updateTransactionAction('tx-1', { description: 'Updated' });

      expect(result).toEqual({ data: null, error: 'Update failed' });
    });

    it('should return null data when update service returns null', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(createMockTransaction());
      vi.mocked(updateTransactionUseCase).mockResolvedValue(
        null as unknown as TransactionMutationResult
      );

      const result = await updateTransactionAction('tx-1', { description: 'Updated' });

      expect(result).toEqual({ data: null, error: null });
    });

    it('should handle non-Error exceptions with fallback message', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(createMockTransaction());
      vi.mocked(updateTransactionUseCase).mockRejectedValue({ code: 'UNKNOWN' });

      const result = await updateTransactionAction('tx-1', { description: 'Updated' });

      expect(result).toEqual({ data: null, error: 'Failed to update transaction' });
    });
  });

  describe('deleteTransactionAction', () => {
    it('should return error when user is not authenticated', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(null);

      const result = await deleteTransactionAction('tx-1');

      expect(result).toEqual({
        data: null,
        error: 'Non autenticato. Effettua il login per continuare.',
      });
    });

    it('should return error when transaction is not found', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(
        null as unknown as TransactionMutationResult
      );

      const result = await deleteTransactionAction('tx-nonexistent');

      expect(result).toEqual({ data: null, error: 'Movimento non trovato' });
    });

    it('should return error when transaction has no user_id', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(
        createMockTransaction({ user_id: null })
      );

      const result = await deleteTransactionAction('tx-1');

      expect(result).toEqual({
        data: null,
        error: 'Il movimento non ha un utente assegnato',
      });
    });

    it('should return error when user cannot access transaction', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser({ id: 'user-1', role: 'member' }));
      vi.mocked(isMember).mockReturnValue(true);
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(
        createMockTransaction({ user_id: 'user-2' })
      );

      const result = await deleteTransactionAction('tx-1');

      expect(result).toEqual({ data: null, error: 'Permesso negato' });
    });

    it('should delete transaction successfully', async () => {
      const mockUser = createMockUser();
      const existingTx = createMockTransaction();

      vi.mocked(getCurrentUser).mockResolvedValue(mockUser);
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(existingTx);
      vi.mocked(deleteTransactionUseCase).mockResolvedValue({
        id: 'tx-1',
        accountBalances: { 'account-1': 1000 },
      });

      const result = await deleteTransactionAction('tx-1');

      expect(result).toEqual({
        data: { id: 'tx-1', accountBalances: { 'account-1': 1000 } },
        error: null,
      });
      expect(deleteTransactionUseCase).toHaveBeenCalledWith('tx-1', repoScope);
    });

    it('should handle service errors gracefully', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(createMockTransaction());
      vi.mocked(deleteTransactionUseCase).mockRejectedValue(new Error('Delete failed'));

      const result = await deleteTransactionAction('tx-1');

      expect(result).toEqual({ data: null, error: 'Delete failed' });
    });

    it('should handle non-Error exceptions with fallback message', async () => {
      vi.mocked(getCurrentUser).mockResolvedValue(createMockUser());
      vi.mocked(getTransactionByIdUseCase).mockResolvedValue(createMockTransaction());
      vi.mocked(deleteTransactionUseCase).mockRejectedValue(null);

      const result = await deleteTransactionAction('tx-1');

      expect(result).toEqual({ data: null, error: 'Failed to delete transaction' });
    });
  });
});
