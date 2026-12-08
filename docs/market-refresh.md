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
  cache freshness or modify the series. No current asset, currency pair, or
  explicitly requested symbol can be downgraded this way.
- **Complete:** all requested work was refreshed or already verified and fresh.

For a new incident requiring exact instruments, an operator can use the local
read-only diagnostic with approved environment configuration:

```bash
pnpm exec tsx scripts/update-market-data-cache.ts --dry-run --private-report=/absolute/path/new-market-report.json
```

This still uses live provider quota; don't repeat while quota is exhausted.
It does not claim refresh leases, persist observations, or rebuild snapshots.
The file is created once with owner-only permissions; keep it outside the
repository and never upload it to GitHub or share it publicly. This option is
blocked in CI and without `--dry-run`. It can diagnose a new attempt, not recover
symbols that were absent from historical public logs.
