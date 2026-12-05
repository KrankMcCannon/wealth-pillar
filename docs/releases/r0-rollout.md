# R0: readiness and measured rollout

> Historical record only. This pilot procedure does not apply to current releases.
> Follow the [Vercel production runbook](vercel-production.md) instead.

R0 leaves the UI and database schema unchanged. It adds a reproducible synthetic
baseline and an **opt-in** route from successful Quality to verified production
publication. The current Git-triggered Netlify release stays in effect until a
coordinated cutover; merging R0 does not activate the new production trigger.

## Why

Git-triggered Netlify builds start on a push independently of the Database
migration workflow, which starts after CI. A clean Netlify environment or an
incompatible pending schema can stop the first build. Do not remove the runtime
preflight, relax the schema gate, or hand the build the DDL credential. The
database remains the same Supabase production project; preview continues on a
GitHub runner and isolated PostgreSQL 17.

## Baselines

- SQL: `pnpm baseline:sql --rows 10000,100000,1000000 --samples 20 --output /tmp/wp-r0-sql.json`.
  See [synthetic SQL methodology](r0-baseline.md). No production DSN or data.
- Browser: `WP_BROWSER_BASELINE_SAMPLES=5 pnpm baseline:browser`, with the existing
  [isolated Clerk/PostgreSQL test setup](../../tests/README.md).
  On GitHub choose **Actions → CI → Run workflow → browser_baseline**.
  It runs after the ordinary required smoke and its teardown, seeds a fresh DB and
  uses the same production-mode build on the disposable preview runner. The
  downloadable artifact contains only the synthetic timings JSON (no traces,
  screenshots, session files or financial data). It adds no work to routine PR CI.
- Browser-cold context does not mean Next.js or PostgreSQL caches are cold.
  These metrics are controlled baseline evidence, not RUM, production latency
  or a promise of performance improvement. Compare the same seed, host and profile.

### Browser reference

Local production-mode Next.js build; Chromium with Pixel 5 emulation, loopback
network, real Clerk development session and fresh synthetic PostgreSQL. Three
observations per route/mode (13 combinations). Example medians for meaningful
rendered content: Home 243 ms, Reports 262 ms and Movements 278 ms from a fresh
browser context; hydrated links to Reports and Movements 94 ms and 111 ms.
Small reference only: a p95/p99 of three samples is effectively the maximum,
not an SLA or field measurement. No measured claim of a speed-up in R0.

## Production activation (separate from merging R0)

1. Wait for successful **CI → Quality** for the R0 squash on protected `master`.
   Confirm that the legacy deploy has published the marker on
   `https://wealthpillar.netlify.app/wealth-pillar-release.json`. It must report
   the live commit. The marker contains only a public Git revision and a format
   name; no database identity or configuration. The build path produces it only
   after the runtime database probe, and the platform publishes it atomically
   with the app.
2. While there are no other pending production builds or master changes, create
   a dedicated Netlify build hook for **master**, named
   `wealth-pillar-production`. Store the hook URL only as **environment secret**
   `WP_NETLIFY_BUILD_HOOK` in GitHub **production-db** (master-only); keep
   `DATABASE_MIGRATION_URL` there and out of Netlify. No broad Netlify API token
   is needed. A hook is a credential: do not paste it in chat, logs or Git.
3. Set `WP_RELEASE_ORCHESTRATED=true` only in Netlify **Production** and set the
   GitHub **repository variable** `WP_ORCHESTRATE_NETLIFY=true` while keeping
   `WP_AUTO_MIGRATE=true`. No pushes while changing both switches. With Netlify
   orchestration on, Git builds are ignored and the build itself rejects a
   non-dedicated hook or a checkout that does not match the SHA in its body.
   The hook is sent no secrets in its body. A master advance between the final
   GitHub check and Netlify dequeue therefore fails closed instead of building
   an unverified revision.
4. Trigger the `Database migration` workflow on master if a verification is
   needed for the current commit. It checks exact successful Quality before
   applying; the second job requires confirmed post-commit migration. If that
   commit is already public, the coordinator deliberately **won’t** trigger a
   redundant build. Verify the full provider handoff on the next intended
   master release. Never run this contract against a production DB to prove
   the local unit tests.

## Retry rules

- Migration/Quality fails: no hook. Resolve the cause and rerun. A successful
  existing journal is a migration no-op. No destructive rollback.
- A release that is no longer master fails the freshness checks. Release the
  successor once its own Quality and migration verification pass.
- A prior claim in GitHub **Deployments → netlify-production** is written
  **before** the hook POST. Rerunning the workflow waits for proof and does not
  automatically POST a duplicate, even if a response was lost. A newer master is also blocked while an earlier claim is unresolved. This is
  deliberate fail-safe behavior, not a provider idempotency guarantee.
- If Netlify confirms no deploy is active and the desired commit is not
  published, start a new **manual** run on `master` with
  `retry_netlify=true`. Never use explicit retry merely because a poll timed out. A GitHub rerun of an explicitly retried run cannot reuse that approval.
- Success means the canonical production origin returns the new exact commit
  in an uncached receipt, not that an HTTP POST was accepted or a preview exists.
  The optional publication job does not apply data or change Git branches.

## Reversible cutover

Before re-enabling legacy Git deploys, disable GitHub
`WP_ORCHESTRATE_NETLIFY`. Then turn off `WP_RELEASE_ORCHESTRATED` in Netlify
Production and retry the exact verified master after reviewing schema status.
Leave the verified production DDL workflow and runtime preflight in place.
This fallback requires the operator to confirm Quality, migration and the
published commit; it is not represented as automated sequencing.

Sources: [Netlify build hooks](https://docs.netlify.com/build/configure-builds/build-hooks/),
[ignore behavior](https://docs.netlify.com/build/configure-builds/ignore-builds/),
[build environment variables](https://docs.netlify.com/build/configure-builds/environment-variables/),
and [GitHub deployment records](https://docs.github.com/en/rest/deployments/deployments).
