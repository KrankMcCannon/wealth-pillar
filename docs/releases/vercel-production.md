# Wealth Pillar production on Vercel

- Use the Vercel project connected to `KrankMcCannon/wealth-pillar`, branch
  `master`, with commit author `KrankMcCannon`. Release exact Git commits,
  never local uploads or synthetic builds.
- For bot-authored dependency PRs, use **Create a merge commit** from the
  authenticated owner rather than squash, which can retain the bot as Git
  author. Verify the resulting author and Production status before proceeding
  with the next dependency PR. Recover from a rejected author with an
  owner-authored release on top of current `master`, not by retrying the
  rejected SHA or relaxing the source check.
- Use Node 24.x, the pnpm version pinned in `packageManager` and Functions
  region `fra1`. Expose the standard Vercel system variables. Keep Vercel
  Authentication on generated deployment URLs and Clerk on app routes.
- Scope `WP_VERCEL_PRODUCTION_ENABLED=true`, `WP_PRODUCTION_SUPABASE_REF`
  and the matching restricted `pool_user` `DATABASE_URL` to Production.
  Keep TLS verification enabled; never install a migration/admin DSN in Vercel.
  Use the approved Vercel origin in `NEXT_PUBLIC_APP_URL`. Keep the existing
  Clerk instance and set matching keys. Configure each used signed webhook
  with its own destination-specific secret before retiring an older endpoint.
- No hosted app preview receives a production secret. The functional preview
  runs in GitHub Actions on disposable PostgreSQL and a Clerk test identity.

## Release and recovery

1. Check the exact release commit and the required GitHub **Quality** result.
   Keep the GitHub `production-db` environment limited to `master`; only
   that workflow can use `DATABASE_MIGRATION_URL`. Nothing changes on live
   Supabase for an app-only release.
2. Vercel can begin a Git-triggered build before migrations complete. For
   schema-dependent releases, ship a backwards-compatible expansion first
   and verify `pending: 0` before merging the app that needs it. See
   [Database migrations](database-migrations.md). Add any new required
   schema/privilege probes to the app's read-only preflight with the app change.
3. The Vercel build checks source, approved DB identity, required schema and
   role in a read-only transaction before writing the release receipt. If a
   schema-dependent build was blocked, do not bypass the check. Confirm the
   migration and current `master`, then build that exact commit from the
   connected Git repository again.
4. Verify `READY`, Production, region `fra1`, and the exact SHA from
   `/wealth-pillar-release.json` on the production alias. Check login plus an
   authenticated, read-only smoke. A page tag or JavaScript HTTP 200 confirms
   only that a telemetry SDK loads, not that an event was ingested. Verify
   a production session in the Web Analytics and Speed Insights dashboards.
5. Check every external hostname, webhook and scheduled job before removing
   its previous hosting project. Verify deliveries after switching; do not
   silently drop webhook events. Preserve the last known-good Vercel deployment
   for app rollback. Do not roll back SQL as part of a hosting rollback.

References: [Vercel Git deployments](https://vercel.com/docs/git),
[System environment variables](https://vercel.com/docs/environment-variables/system-environment-variables).
