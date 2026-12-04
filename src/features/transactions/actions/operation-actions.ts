'use server';

import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth/cached-auth';
import { readFinancialOperation } from '@/server/use-cases/shared/financial-operation';

export async function getFinancialOperationAction(kind: string, operationId: string) {
  const actor = await getCurrentUser();
  if (!actor) return { data: null, error: 'Non autenticato' };
  const input = z
    .object({ kind: z.string().min(1).max(100), operationId: z.uuid() })
    .parse({ kind, operationId });
  const data = await readFinancialOperation(actor, input.kind, input.operationId);
  // During a rollback, recover a committed receipt but do not grant permission
  // to re-send an idempotency key to a writer that currently ignores it.
  if (data.status === 'unknown' && process.env.DB_DURABLE_OPERATIONS === 'false')
    return { data: null, error: 'OPERATION_REPLAY_UNAVAILABLE' };
  return { data, error: null };
}
