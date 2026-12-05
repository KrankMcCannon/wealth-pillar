import { cacheLife, cacheTag } from 'next/cache';
import { financialDateKey } from '@/lib/utils/financial-date';
import type { RecurringTransactionSeries } from '@/lib/types';
import { serialize } from '@/lib/utils/serializer';
import { RecurringRepository } from '@/server/repositories/recurring.repository';
import { withDatabaseOperation } from '@/server/db/telemetry';

export interface RecurringLedgerData {
  series: RecurringTransactionSeries[];
  accountNames: Record<string, string>;
  day: string;
}

export function getRecurringLedgerData(
  groupId: string,
  scope: Readonly<{ memberId?: string; selectedUserId?: string }>
): Promise<RecurringLedgerData> {
  const day = financialDateKey(new Date());
  return withDatabaseOperation('recurring-ledger', () =>
    getCachedRecurringLedger(groupId, day, scope)
  );
}

async function getCachedRecurringLedger(
  groupId: string,
  day: string,
  scope: Readonly<{ memberId?: string; selectedUserId?: string }>
): Promise<RecurringLedgerData> {
  'use cache';
  cacheLife('minutes');
  cacheTag(
    `group:${groupId}:recurring`,
    `group:${groupId}:transactions`,
    `group:${groupId}:accounts`
  );
  if (scope.memberId) cacheTag(`user:${scope.memberId}:recurring`);
  const result = await RecurringRepository.findForLedger({ groupId, day, ...scope });
  return {
    day,
    series: serialize(
      result.map(({ series, recordedDates }) => ({
        ...series,
        amount: Number(series.amount),
        recorded_dates: recordedDates,
      }))
    ) as unknown as RecurringTransactionSeries[],
    accountNames: Object.fromEntries(
      result.map(({ series, accountName }) => [series.account_id, accountName])
    ),
  };
}
