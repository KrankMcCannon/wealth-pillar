import { minorUnitsToPresentation } from '@/lib/utils/exact-money';

export interface SignedActivity {
  readonly netCents: bigint;
  readonly contributionCount: number;
}

export const emptyActivity: SignedActivity = { netCents: BigInt(0), contributionCount: 0 };

export function addActivity(
  activity: SignedActivity,
  cents: bigint,
  count: number
): SignedActivity {
  return {
    netCents: activity.netCents + cents,
    contributionCount: activity.contributionCount + count,
  };
}

/** JSON-safe presentation boundary; zero total never erases observed activity. */
export function presentActivity({ netCents, contributionCount }: SignedActivity) {
  return { total: minorUnitsToPresentation(netCents), contributionCount };
}

export type PresentedActivity = ReturnType<typeof presentActivity>;
