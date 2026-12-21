# Market refresh: interpreting the scheduled job

The GitHub job summary groups failures by required or optional work, provider
(Twelve Data or Frankfurter), and reason. Deferred work is listed separately.
The logs and summary never include symbols, provider messages or request URLs.

- **Failed:** required failures, unknown optional failures, provider problems,
  and deferred work fail the job. The existing snapshot step still attempts to
  persist complete portfolio history. Its success is not a successful quote refresh.
- **Degraded:** only an optional Twelve Data entry with an explicit 404 in both
  time-series and quote lookups and usable existing history is non-blocking.
  GitHub shows a warning. A gap does not prove a delisting and does not update
  cache freshness or modify the series. Only the optional sweep records the attempt
  and retries these gaps on a separate cooldown (24 hours, then progressively up to
  seven days). Less recently attempted/verified catalog symbols go first. No current asset, currency pair, or
  explicitly requested symbol can be downgraded this way.
- **Complete:** all requested work was refreshed or already verified and fresh.

Release order: apply migration 0007 with the approved
`pnpm db:release --production --apply` before publishing a release that depends
on it. The deployment and market job probe the new columns before proceeding.
The existing quote values and public access controls are unchanged.

For a new incident requiring exact instruments, an operator can use the local
read-only diagnostic with approved environment configuration:

```bash
pnpm exec tsx scripts/update-market-data-cache.ts --dry-run --private-report=/absolute/path/new-market-report.json
```

This still uses live provider quota; don't repeat while quota is exhausted.
It does not claim refresh leases, persist observations, or rebuild snapshots.
The destination is reserved exclusively with owner-only permissions before any
requests. A failed or interrupted run may leave an incomplete private file; use
a new path on retry. Keep reports outside the
repository and never upload it to GitHub or share it publicly. This option is
blocked in CI and without `--dry-run`. It can diagnose a new attempt, not recover
symbols that were absent from historical public logs.

## Frankfurter: incremental FX updates and history repair

The routine job requests 14 calendar days, including today in UTC, when the
stored series spans the start of that window. The cache keeps older dates and
merges corrected observations by date. Empty or too short a cache, or a gap
since the last observation extending outside the window, triggers the standard
two-year fetch. Missing or older-only responses do not verify freshness; a
same-day rate is valid, including when no new rate is published over a weekend.

For an isolated older gap in an otherwise current series, an operator can
request two years for just the affected pairs using the approved environment:

```bash
pnpm exec tsx scripts/update-market-data-cache.ts --fx-full-history --symbols=EUR/USD,EUR/CHF --dry-run
pnpm exec tsx scripts/update-market-data-cache.ts --fx-full-history --symbols=EUR/USD,EUR/CHF
```

The first command checks the provider without writing. The second merges
observations under the existing lease, bypassing only the recent-check interval
for those explicit pairs. It does not repair dates older than two years or
rebuild portfolio snapshots. Do not run it in parallel with the scheduled job.
