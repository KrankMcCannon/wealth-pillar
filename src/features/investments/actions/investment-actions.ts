'use server';

import { logServerActionError } from '@/lib/server-action/action-error';

import { runDurableAction, runPreparedDurableAction } from '@/lib/server-action/run-durable-action';

import { getTranslations } from 'next-intl/server';
import { invalidateInvestmentCaches } from '@/lib/utils/cache-utils';
import { getCurrentUser } from '@/lib/auth/cached-auth';
import {
  prepareInvestmentCreation,
  commitInvestmentCreation,
  deleteInvestmentUseCase,
  getInvestmentByIdForUserUseCase,
  prepareInvestmentUpdate,
  commitInvestmentUpdate,
} from '@/server/use-cases/investments/investment.use-cases';
import { investments } from '@/server/db/schema';
import type { Database } from '@/lib/types/database.types';
import type { ServiceResult } from '@/lib/types/service-result';

type InvestmentInsert = Database['public']['Tables']['investments']['Insert'];
type InvestmentRow = typeof investments.$inferSelect;

export async function getInvestmentByIdAction(id: string): Promise<ServiceResult<InvestmentRow>> {
  try {
    const currentUser = await getCurrentUser();
    if (!currentUser) return { data: null, error: 'UNAUTHENTICATED' };

    const data = await getInvestmentByIdForUserUseCase(id, currentUser.id);
    if (!data) return { data: null, error: 'NOT_FOUND' };
    return { data, error: null };
  } catch (error) {
    logServerActionError('Error fetching investment:', error);
    return {
      data: null,
      error: error instanceof Error ? error.message : 'Failed to fetch investment',
    };
  }
}

export async function updateInvestmentAction(
  input: {
    id: string;
    name: string;
    symbol: string;
    amount: number;
    shares_acquired: number;
    currency: string;
    tax_paid: number;
    created_at: Date | string;
    currency_rate?: number;
    expectedVersion?: string | null | undefined;
    net_earn?: number;
  },
  operationId?: string
): Promise<ServiceResult<InvestmentRow>> {
  return runPreparedDurableAction(
    'updateInvestmentAction',
    [input],
    operationId,
    (actor) =>
      investmentResult(async () => {
        if (input.expectedVersion === undefined) throw new Error('INVESTMENT_VERSION_CONFLICT');
        return prepareInvestmentUpdate(
          input.id,
          actor.id,
          {
            name: input.name,
            symbol: input.symbol.toUpperCase(),
            amount: input.amount,
            shares_acquired: input.shares_acquired,
            currency: input.currency,
            tax_paid: input.tax_paid ?? 0,
            net_earn: input.net_earn ?? 0,
            created_at: new Date(input.created_at).toISOString(),
          },
          input.expectedVersion
        );
      }),
    (actor, prepared) =>
      investmentResult(async () => {
        const updated = await commitInvestmentUpdate(prepared);
        if (!updated) throw new Error('NOT_FOUND');
        invalidateInvestmentCaches({ groupId: actor.group_id, userId: actor.id });
        return updated;
      })
  );
}

export async function createInvestmentAction(
  input: Omit<InvestmentInsert, 'user_id' | 'id' | 'created_at' | 'updated_at'> & {
    created_at?: Date | string;
  },
  operationId?: string
): Promise<ServiceResult<InvestmentRow>> {
  return runPreparedDurableAction(
    'createInvestmentAction',
    [input],
    operationId,
    (actor) =>
      investmentResult(() =>
        prepareInvestmentCreation({
          name: input.name,
          symbol: input.symbol.toUpperCase(),
          amount: input.amount,
          shares_acquired: input.shares_acquired,
          currency: input.currency,
          tax_paid: input.tax_paid ?? 0,
          net_earn: input.net_earn ?? 0,
          created_at: new Date(input.created_at ?? new Date()).toISOString(),
          user_id: actor.id,
        })
      ),
    (actor, prepared) =>
      investmentResult(async () => {
        const created = await commitInvestmentCreation(prepared);
        if (!created) throw new Error('NOT_FOUND');
        invalidateInvestmentCaches({ groupId: actor.group_id, userId: actor.id });
        return created;
      })
  );
}

async function investmentResult<T>(run: () => Promise<T>): Promise<ServiceResult<T>> {
  try {
    return { data: await run(), error: null };
  } catch (error) {
    const code = error instanceof Error ? error.message : null;
    if (code === 'INVESTMENT_VERSION_CONFLICT' || code === 'EXCHANGE_RATE_UNAVAILABLE') {
      const t = await getTranslations('Currency');
      return {
        data: null,
        errorCode: code,
        error: t(code === 'INVESTMENT_VERSION_CONFLICT' ? 'investmentConflict' : 'saveUnavailable'),
      };
    }
    if (code === 'NOT_FOUND') return { data: null, error: 'NOT_FOUND', errorCode: 'NOT_FOUND' };
    // Unexpected write/transport failures must remain uncertain until a receipt is checked.
    logServerActionError('Error saving investment:', error);
    throw error;
  }
}

/** Delete only an entry owned by the current user, atomically in the repository. */
export async function deleteInvestmentAction(
  id: string,
  operationId?: string
): Promise<ServiceResult<boolean>> {
  return runDurableAction('deleteInvestmentAction', [id], operationId, async () => {
    try {
      const currentUser = await getCurrentUser();
      if (!currentUser) return { data: null, error: 'UNAUTHENTICATED' };
      const deleted = await deleteInvestmentUseCase(id, currentUser.id);
      if (!deleted) return { data: null, error: 'NOT_FOUND' };
      invalidateInvestmentCaches({ groupId: currentUser.group_id, userId: currentUser.id });
      return { data: true, error: null };
    } catch {
      return { data: null, error: 'DELETE_FAILED' };
    }
  });
}
