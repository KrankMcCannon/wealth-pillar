# Database migrations

Production migrations have one entry point and use Wealth Pillar's existing
`wealth_pillar_migrations.journal`. Do not run `supabase db push` against this
database: it would start tracking a different migration history.

## One-time setup

Use the repository's Node version (`.nvmrc`) and pnpm version (`packageManager`).
Use an administrative PostgreSQL URI for the production project, from
**Supabase → Connect → URI → Session pooler**. Use port **5432** and the username
`postgres.<project-ref>`. Percent-encode special characters in the
database password. The direct host is also supported for networks with IPv6.
The transaction pooler (6543) and runtime `pool_user` cannot be used for DDL.

For local operation, save the URI as `DATABASE_MIGRATION_URL` in the gitignored
`.env.migrate.local` and restrict file access to your account. Do not copy it
into the app's `.env`, the clipboard of a shared session, chat, logs, or a
`NEXT_PUBLIC_*` variable. The script ignores the local file in GitHub Actions.

For hosted operation, create the GitHub environment `production-db` and
restrict its deployment branches to **master only** before adding the
`DATABASE_MIGRATION_URL` environment secret. Do not install it as a repository
secret or reuse hosted runtime credentials. Protect `master` with Quality
required and review code that executes in the production job. Add an approval
gate if available and desired. The workflow must exist on the default branch
before it can be dispatched. There is no new Supabase project.

## Run

- Read-only journal/catalog status: `pnpm db:release --production`.
- Apply with post-commit verification: `pnpm db:release --production --apply`.
- From any computer with GitHub access after setup:
  `gh workflow run db-migrate.yml --repo KrankMcCannon/wealth-pillar --ref master`,
  or **Actions → Database migration → Run workflow → master**.
- Optional automatic execution: set the GitHub repository variable
  `WP_AUTO_MIGRATE=true`. The workflow runs only after successful CI for a push
  to `master` from this repository, and refuses an obsolete commit. PR previews
  never receive production credentials.

Success is reported only after commit and a separate read-only transaction
showing `pending: 0`. Re-running at the same schema is a no-op. A lost
connection while committing leaves the outcome unconfirmed; run the read-only
status command before retrying. Hash mismatches, schema drift and unexpected
data stop execution. Do not repair the journal to bypass a failed check.

Vercel's Git-triggered build is separate: it can start before this workflow.
For migration-dependent changes, deploy a backwards-compatible expansion first,
verify `pending: 0` on the approved production database, then release the app
that depends on it. If the read-only Vercel preflight blocks a raced build,
verify migration success and current master, then build that exact Git commit
again as `KrankMcCannon` and confirm the public receipt. Never use admin SQL
inside a Next.js build or request. See the [production runbook](vercel-production.md).

## Historical cleanup before 0004

Migration 0004 deliberately refuses ambiguous category assignments. If the
deployment has approved historical overlaps, set `WP_BUDGET_HISTORY_REPAIR`
in the same protected environment or gitignored local file, with this shape:

```json
{
  "owner": "<approved owner UUID>",
  "keep": "<retained budget UUID>",
  "drop": "<other budget UUID>",
  "keepDescription": "<retained budget label>",
  "dropDescription": "<other budget label>",
  "category": "<approved category key>",
  "periods": ["<approved closed period UUID>"]
}
```

Use the pre-approved exact mapping for this deployment. Never commit production
identifiers for owners, budgets, or periods. It is not a generic deduplicator:
it validates the owner, labels, closed periods and full overlap set, removes only
the redundant category reference, and checks the final mapping and preservation
of all other snapshot fields. The cleanup, DDL and journal update commit or
roll back together. The variable is ignored once 0004 is applied; remove it after
successful release. This is not a backup or a rollback plan after commit.

## Testing and migration conventions

Use `pnpm db:release --local --apply` only with a disposable loopback
`wealth_pillar_*` database and fixture roles. The CI preview exercises the same
entry point on PostgreSQL 17 with synthetic data before Chromium smoke testing.
Keep applied SQL immutable and add new registered versions. Store application
schema and data prerequisites in the repository; keep approved environment data
outside it. Keep changes compatible with the previous app during rollout. Use
expand/backfill/contract for breaking changes and a separately reviewed path for
DDL that cannot run inside a transaction, such as `CREATE INDEX CONCURRENTLY`.

## References

- [Supabase: database connections](https://supabase.com/docs/guides/database/connecting-to-postgres) and [migration deployment](https://supabase.com/docs/guides/deployment/database-migrations)
- [PostgreSQL 17: explicit locking](https://www.postgresql.org/docs/17/explicit-locking.html) and [transaction settings](https://www.postgresql.org/docs/17/runtime-config-client.html)
- [Next.js: environment variables](https://nextjs.org/docs/app/guides/environment-variables) and [TypeScript: noEmit](https://www.typescriptlang.org/tsconfig/noEmit.html)
- [pnpm: run](https://pnpm.io/cli/run) and [frozen install](https://pnpm.io/cli/install)
- [GitHub: deployment environments](https://docs.github.com/en/actions/deployment/targeting-different-environments/managing-environments-for-deployment)
