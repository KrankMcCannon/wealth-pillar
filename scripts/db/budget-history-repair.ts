import type { TransactionSql } from 'postgres';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { ReleaseError } from './release-target';

const scopeSchema = z
  .strictObject({
    owner: z.uuid(),
    keep: z.uuid(),
    drop: z.uuid(),
    keepDescription: z.string().min(1),
    dropDescription: z.string().min(1),
    category: z.string().min(1),
    periods: z
      .array(z.uuid())
      .min(1)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .refine((scope) => scope.keep !== scope.drop);

export function parseBudgetRepair(raw: string | undefined) {
  if (!raw) return undefined;
  try {
    return scopeSchema.parse(JSON.parse(raw));
  } catch {
    throw new ReleaseError(
      'The approved budget history mapping is not valid JSON or has invalid fields.'
    );
  }
}
type Scope = z.infer<typeof scopeSchema>;

function requireMatch(actual: unknown, expected: unknown, reason: string) {
  if (!isDeepStrictEqual(actual, expected)) throw new ReleaseError(reason);
}

export async function repairBudgetHistory(tx: TransactionSql, scope: Scope) {
  await tx`lock table public.budget_periods, public.budgets, public.budget_categories in share row exclusive mode`;
  const budgets = await tx`select id::text as id, user_id::text as owner, description
    from public.budgets where id = any(${[scope.keep, scope.drop]}::uuid[])`;
  if (
    budgets.length !== 2 ||
    budgets.some((b) => b.owner !== scope.owner) ||
    !budgets.some((b) => b.id === scope.keep && b.description === scope.keepDescription) ||
    !budgets.some((b) => b.id === scope.drop && b.description === scope.dropDescription)
  ) {
    throw new ReleaseError('The two budgets no longer match their approved owner and labels.');
  }
  const periodIds = [...scope.periods].sort();
  const readPeriods = async () =>
    Array.from(
      await tx`select p.id::text, p.user_id::text as owner, p.is_active,
    p.budgets_snapshot, to_jsonb(p) - 'budgets_snapshot' as unchanged
    from public.budget_periods p where p.id = any(${periodIds}::uuid[]) order by p.id`
    );
  type Budget = Record<string, unknown> & { id: string; categories: string[] };
  const before = await readPeriods();
  if (
    before.length !== periodIds.length ||
    before.some(
      (row) =>
        row.owner !== scope.owner ||
        row.is_active ||
        !Array.isArray(row.budgets_snapshot) ||
        ![scope.keep, scope.drop].every((id) => {
          const matching = row.budgets_snapshot.filter((item: Budget | null) => item?.id === id);
          return (
            matching.length === 1 &&
            (matching[0].user_id ?? matching[0].userId) === scope.owner &&
            Array.isArray(matching[0].categories) &&
            matching[0].categories.filter((key: unknown) => key === scope.category).length === 1
          );
        })
    )
  ) {
    throw new ReleaseError('The closed budget periods no longer match the approved mapping.');
  }
  const conflicts = await tx`select p.id::text as id, c.key
    from public.budget_periods p
    cross join lateral jsonb_array_elements(case when jsonb_typeof(p.budgets_snapshot) = 'array'
      then p.budgets_snapshot else '[]'::jsonb end) i(item)
    cross join lateral jsonb_array_elements_text(case when jsonb_typeof(i.item->'categories') = 'array'
      then i.item->'categories' else '[]'::jsonb end) c(key)
    group by p.id, c.key having count(*) > 1 order by p.id, c.key`;
  requireMatch(
    conflicts.map((row) => [row.id, row.key]),
    periodIds.map((id) => [id, scope.category]),
    'Unapproved historical overlaps were found. No changes were committed.'
  );
  const changed = await tx`update public.budget_periods p
    set budgets_snapshot = (select jsonb_agg(case when item->>'id' = ${scope.drop}
      then jsonb_set(item, '{categories}', (item->'categories') - ${scope.category}::text)
      else item end order by position)
      from jsonb_array_elements(p.budgets_snapshot) with ordinality as i(item, position))
    where p.user_id = ${scope.owner} and p.id = any(${periodIds}::uuid[])
    returning p.id::text as id`;
  requireMatch(
    changed.map((row) => row.id).sort(),
    periodIds,
    'Unexpected number of changed periods.'
  );
  const expected = before.map((row) => ({
    ...row,
    budgets_snapshot: row.budgets_snapshot.map((item: Budget) =>
      item.id === scope.drop
        ? { ...item, categories: item.categories.filter((key) => key !== scope.category) }
        : item
    ),
  }));
  return async () => {
    requireMatch(await readPeriods(), expected, 'Unexpected change to historical budget data.');
    const mapping = await tx`select period_id::text as id, budget_id
      from public.budget_period_categories where period_id = any(${periodIds}::uuid[])
      and category_key = ${scope.category} order by period_id`;
    requireMatch(
      mapping.map((row) => [row.id, row.budget_id]),
      periodIds.map((id) => [id, scope.keep]),
      'Historical category assignment did not match the approved budget.'
    );
  };
}
