# Financial integrity integration tests

These tests exercise the real repositories and use cases against PostgreSQL,
including category dependencies across live and historical records with concurrent deletion/reference guards, empty/invalid/unchanged market refreshes, dated EUR/USD portfolio snapshots, every cross-group budget-period action, ownerless transaction visibility, category catalog isolation, durable category keys, complete reports over 5,000 entries with Rome day boundaries, complete idempotent portfolio snapshots and retained quotes, ordered balance revisions, bulk user deletion with transfer reconciliation, cross-group budget/recurring authorization, the recurring-frequency migration and guarded rollback (including forced errors and lock contention),
atomic portfolio history invalidation, authoritative balance responses, bounded ledger
scans preserving PostgreSQL microseconds, transfer reconciliation, rollback, concurrent edits/deletes, idempotent CSV
imports using the production partial unique index, historical snapshots with 12,000 rows,
concurrent budget period operations, rollback of neighboring date edits, and complete
budget totals under narrow report filters and overflowing transaction lists, and
validated preference updates with rejected ownership changes.

They also force both lock orderings between account balance recalculation and
ledger mutations, and verify the server-only database migration against anonymous,
authenticated, service and pooler roles, including views, privileged RPCs and future
objects. Access-control fixtures are fully rolled back, including their roles.

Create a dedicated empty local database, then run:

```sh
createdb wealth_pillar_test
DATABASE_URL=postgres://localhost/wealth_pillar_test pnpm test:integration
```

The configuration accepts only a loopback host and the database name
`wealth_pillar_test`. The suite creates and removes its own `accounts`,
`transactions`, `budget_periods`, `user_preferences` and the resource-isolation fixture tables. It does not load the app's `.env`
or use Supabase. Run these tests separately from the unit suite (`pnpm test`).

## Production-shaped schema

`baseline-migrations.test.ts` verifies empty reconstruction, guarded adoption, concurrent-index catalog equivalence and rejection of drift. `consolidated-financial.test.ts` uses the active migrations and local-only Supabase auth prerequisites for command, authorization, association, reconciliation and keyset checks. Some older integration tests retain narrower fixtures and do not themselves certify the full schema. `transport-recovery.test.ts` injects a lost post-commit response through a local TCP proxy.

## Financial invariants and regression coverage

Assert the same invariant at each materially different boundary rather than
building a single generic fixture. A backend receipt test does not replace the
browser recovery test, and fresh PostgreSQL fixtures do not certify live data.

| Invariant                        | Tests exercising the contract                                                                                                                                                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Identity and idempotency         | `consolidated-financial.test.ts` exercises concurrent retries and distinct identical transaction/investment intents through plain and prepared actions. `transport-recovery.test.ts` drops a COMMIT response; `../pending-operations.spec.ts` verifies browser recovery. |
| Atomicity and write concurrency  | `consolidated-financial.test.ts` checks rollback across resources and stale investment edits. `financial-integrity.test.ts` checks both ledger/recalculation lock orderings and transfer reconciliation.                                                                 |
| Consistent reads                 | `consolidated-financial.test.ts` commits a concurrent position and history change during an overview and verifies the stable snapshot. It also checks dashboard, account and ledger agreement across writes.                                                             |
| Authorization                    | `database-access.test.ts` checks database roles. `review-consistency.test.ts` checks group boundaries for budgets and recurring operations. `consolidated-financial.test.ts` checks receipt visibility after revocation.                                                 |
| Exact values and historical data | `consolidated-financial.test.ts` checks penny-level balances and durable historical budget indexes. `review-consistency.test.ts` checks complete reports and dated multi-currency history.                                                                               |
| Cache and refresh consistency    | `consolidated-financial.test.ts` preserves the authoritative receipt when invalidation fails; `review-consistency.test.ts` checks atomic history invalidation, and `daily-review.test.ts` checks quote retention and refresh lease fencing.                              |
