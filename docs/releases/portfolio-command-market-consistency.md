# Portfolio, durable commands and market-data consistency

Base: production commit `5065c8b`. Treat the application's expansion and any
older unapplied migrations as separate release concerns. Do not start the new
application/job before the required schema is verified. Never use a production
database with the local test scripts below.

## Contracts

- Portfolio positions and stored history are read in one short, read-only
  repeatable-read transaction. Values, expenses and returns use the same lots.
  Market series have their own provider dates and are handled after the read.
  Amount paid and market value are different allocations; incomplete market values
  never silently become percentages over a partial portfolio.
- Investment FX is prepared outside the command transaction. Row ownership and
  the version are checked at commit, and this repository advances its
  millisecond-formatted version under row lock even on rapid successive edits.
  Unchanged currency/date do not rewrite FX. A verified receipt is replayable
  without the provider. Old edit forms without a version must be reopened before
  a new mutation; their previously committed receipts remain replayable. Prepared
  commands may return a terminal rejection only
  before writing; unexpected failures must throw so writes and receipt roll back.
- After an uncertain response, verify the receipt or replay the original identity.
  Matching in-memory payloads are frozen by cloning at confirmation. IndexedDB
  stores the operation ID, scope/slot and payload hash, not the financial inputs.
  After reload a user can verify or explicitly re-enter the exact original
  content. The original hash must match before any network resend. A different
  command in the same slot remains blocked until the first is reconciled.
- The market job refreshes warm data; requests only load the provider on a cold
  miss. Both use a PostgreSQL lease and one provider retry policy. A lease is not
  held as an open transaction. Failed checks do not advance freshness; a valid
  unchanged series advances only `last_checked_at`. An older quote remains old
  even if checked today. FX uses persisted history only for missing display
  pairs; purchase-date verification never guesses or uses a future exchange rate.

## Release and rollback

1. Verify context and journal, not just CI or the preview build. On isolated
   PostgreSQL 17, rehearse all pending migrations in order. If `0004` is pending,
   explicitly resolve any overlaps in historical budget snapshots before
   attempting `0005`; choose the historical mapping with the data owner. Never
   drop, deduplicate across budgets, or reassign records by guesswork. After
   rehearsal, `pnpm db:verify:release` must exit successfully with zero pending
   migrations. See [CI and deployment gates](../../.github/CI.md).
2. Keep the three new columns nullable, including for previously stored quotes.
   Do not backfill the check timestamp with the price date. Verify the app using the isolated GitHub preview and rehearse the cron
   against synthetic data before production. Confirm coverage, lease expirations,
   calls per symbol, rate limits and command/DB latency.
3. Promote the application and job separately from the schema only after the
   release gates and human approval. For application rollback, retain the
   additive columns and receipts; roll back the app/job, never delete processed
   monetary data. If durability is off, committed receipts may still be
   verified but unknown ones must not be automatically resent.
4. If data reconciliation is needed, inspect a synthetic or explicitly
   authorized copy first. Do not blanket-update historical FX. Edit only values
   traceable to a trusted dated quote, after a dry run and review.

Local verification:

```sh
pnpm typecheck
pnpm lint
pnpm exec vitest run
DATABASE_URL=postgres://localhost/wealth_pillar_test pnpm test:integration
DATABASE_URL=postgres://localhost/wealth_pillar_test pnpm exec tsx scripts/db/benchmark-portfolio-read.ts
```

The benchmark isolates the old and new SQL read patterns with synthetic rows;
it does not measure Netlify, Clerk, rendering, provider latency or production
service-level objectives. The browser receipt tests also support an isolated
HTML fixture and require no live credentials for that portion.
