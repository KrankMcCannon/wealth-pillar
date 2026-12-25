import { getCurrentUser } from '@/lib/auth/cached-auth';
import type { User } from '@/lib/types';
import type { ServiceResult } from '@/lib/types/service-result';
import {
  executeFinancialOperation,
  readFinancialOperation,
} from '@/server/use-cases/shared/financial-operation';
import { actionErrorMessage } from './action-error';
import { recordDatabaseEvent } from '@/server/db/telemetry';
import { performanceStage, tracePerformance } from '@/server/db/performance-trace';
import { financialSavepoint } from '@/server/repositories/db-executor';

class RejectedAction extends Error {
  constructor(readonly result: ServiceResult<unknown>) {
    super('Action rejected');
  }
}

async function executeWithReceipt<T>(execute: () => Promise<ServiceResult<T>>) {
  try {
    return await financialSavepoint(async () => {
      const result = await execute();
      if (result.error) throw new RejectedAction(result);
      return result;
    });
  } catch (error) {
    if (error instanceof RejectedAction && error.result.errorCode !== 'OUTCOME_UNKNOWN')
      return error.result as ServiceResult<T>;
    throw error;
  }
}

/** Rollout switch supports the previous application during expand/adopt. */
export async function runDurableAction<T>(
  kind: string,
  payload: unknown,
  operationId: string | undefined,
  execute: () => Promise<ServiceResult<T>>
): Promise<ServiceResult<T>> {
  const run = () => invokeDurableAction(kind, payload, operationId, execute);
  return kind === 'createTransactionAction'
    ? tracePerformance('transaction-create', run, (result) => Boolean(result.error))
    : run();
}
async function invokeDurableAction<T>(
  kind: string,
  payload: unknown,
  operationId: string | undefined,
  execute: () => Promise<ServiceResult<T>>
): Promise<ServiceResult<T>> {
  if (process.env.DB_DURABLE_OPERATIONS === 'false') return execute();
  try {
    const actor = await performanceStage('auth', getCurrentUser);
    if (!actor?.group_id)
      return { data: null, error: 'Non autenticato', errorCode: 'UNAUTHORIZED' };
    return await executeFinancialOperation({
      actor,
      kind,
      operationId,
      payload,
      execute: () => executeWithReceipt(execute),
    });
  } catch (error) {
    if (error instanceof RejectedAction) return error.result as ServiceResult<T>;
    recordDatabaseEvent('mutation.unknown');
    return {
      data: null,
      error: actionErrorMessage(error, 'Operazione non completata'),
      errorCode: 'OUTCOME_UNKNOWN',
    };
  }
}

/** Resolve external data before acquiring the financial command lock. The transaction
 * still owns final authorization, version checks, writes and receipt publication.
 * The commit callback may return a rejection only before writing; unexpected
 * failures must throw so that effects and the receipt are rolled back together. */
export async function runPreparedDurableAction<P, T>(
  kind: string,
  payload: unknown,
  operationId: string | undefined,
  prepare: (actor: User) => Promise<ServiceResult<P>>,
  execute: (actor: User, prepared: P) => Promise<ServiceResult<T>>
): Promise<ServiceResult<T>> {
  try {
    const actor = await getCurrentUser();
    if (!actor?.group_id)
      return { data: null, error: 'Non autenticato', errorCode: 'UNAUTHORIZED' };
    const durable = process.env.DB_DURABLE_OPERATIONS !== 'false';
    const recover = async (): Promise<ServiceResult<T> | undefined> => {
      if (!durable || !operationId) return;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operationId))
        throw new Error('INVALID_OPERATION_ID');
      const receipt = await readFinancialOperation(actor, kind, operationId, { payload });
      if (receipt.status === 'committed') return receipt.result as ServiceResult<T>;
    };
    const recovered = await recover();
    if (recovered) return recovered;
    const prepared = await prepare(actor);
    // Preparation has no writes. A definitive rejection is committed as a
    // receipt too, so another delivery of the same ID cannot start it again.
    const run = () =>
      prepared.error || !prepared.data
        ? Promise.resolve({ ...prepared, data: null } satisfies ServiceResult<T>)
        : execute(actor, prepared.data);
    return durable
      ? await executeFinancialOperation({
          actor,
          kind,
          operationId,
          payload,
          execute: () => executeWithReceipt(run),
        })
      : await run();
  } catch (error) {
    if (error instanceof RejectedAction) return error.result as ServiceResult<T>;
    recordDatabaseEvent('mutation.unknown');
    return {
      data: null,
      error: actionErrorMessage(error, 'Operazione non completata'),
      errorCode: 'OUTCOME_UNKNOWN',
    };
  }
}
