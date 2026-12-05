'use server';

import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth/cached-auth';
import { normalizeMoneyAmount } from '@/lib/utils/exact-money';
import {
  sendToMemberKind,
  type MemberTransferInput,
  type MemberTransferReceipt,
} from '@/lib/types/member-transfer';
import type { ServiceResult } from '@/lib/types/service-result';
import { executeFinancialOperation } from '@/server/use-cases/shared/financial-operation';
import {
  MemberTransferDenied,
  postMemberTransfer,
  setMemberTransferDestination,
} from '@/server/use-cases/transactions/member-transfers';

const intentSchema = z.strictObject({
  recipientId: z.uuid(),
  sourceAccountId: z.uuid(),
  amount: z
    .string()
    .regex(/^\d{1,13}(?:\.\d{1,2})?$/)
    .max(16),
});

const rejected = {
  data: null,
  error: 'MEMBER_TRANSFER_UNAVAILABLE',
  errorCode: 'REJECTED',
} as const;
const unknown = { data: null, error: 'OUTCOME_UNKNOWN', errorCode: 'OUTCOME_UNKNOWN' } as const;

export async function sendToMemberAction(
  input: MemberTransferInput,
  operationId: string
): Promise<ServiceResult<MemberTransferReceipt>> {
  const cmd = intentSchema.safeParse(input);
  if (!cmd.success || !z.uuid().safeParse(operationId).success) return rejected;
  const actor = await getCurrentUser();
  if (!actor?.group_id) return rejected;
  const intent = { ...cmd.data, amount: normalizeMoneyAmount(cmd.data.amount) };

  try {
    return await executeFinancialOperation({
      actor,
      kind: sendToMemberKind,
      payload: [intent],
      operationId,
      execute: async () => {
        try {
          return { data: await postMemberTransfer(actor, intent), error: null };
        } catch (error) {
          if (error instanceof MemberTransferDenied) return rejected;
          throw error;
        }
      },
    });
  } catch {
    return unknown;
  }
}

export async function changeMemberTransferDestinationAction(
  input: string | null
): Promise<ServiceResult<{ saved: true }>> {
  const target = z.uuid().nullable().safeParse(input);
  if (!target.success) return rejected;
  const actor = await getCurrentUser();
  if (!actor?.group_id) return rejected;
  try {
    return await executeFinancialOperation({
      actor,
      kind: 'changeMemberTransferDestinationAction',
      payload: [target.data],
      execute: async () => {
        try {
          await setMemberTransferDestination(actor, target.data);
          return { data: { saved: true as const }, error: null };
        } catch (error) {
          if (error instanceof MemberTransferDenied) return rejected;
          throw error;
        }
      },
    });
  } catch {
    return unknown;
  }
}
