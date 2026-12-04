# CI, preview and release gates

`Quality` is the required GitHub Actions check on `master`. It waits for static
checks, both complete Vitest projects, the complete isolated PostgreSQL 17
suite, a production-mode build and authenticated Chromium smoke. PRs also
require the Netlify preview status for their **exact head SHA**. An absent,
failing, cancelled or skipped required job is a failure, not a green check.
A manually dispatched run does not replace a PR run.

## What each green status proves

| Check                     | Evidence                                                                                                   | Does not prove                                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Unit / PostgreSQL         | Nonempty machine-readable reports, no skipped/failed cases, isolated DB                                    | Live Supabase catalog or data                                                                            |
| Chromium smoke            | Real Clerk development session; application uses `pool_user`; disposable DB; minimum eight completed cases | The two IndexedDB cases mock network outcomes; this is not Netlify or end-to-end server receipt recovery |
| Production build          | A deployable Next build with synthetic config                                                              | Reachability, database migration status or actual Clerk keys                                             |
| Netlify preview readiness | Same-commit preview built after checking the approved preview DB and required runtime schema               | A signed-in check against the actual deployed preview, production migrations or data compatibility       |

The affected-file selector is no longer on the gating path. Import graphs
cannot observe database, provider, configuration and runtime boundaries with
enough confidence for an allow-to-skip decision. PRs run against the GitHub
merge candidate; the Netlify result is explicitly checked against the PR head.

`Quality` waits up to five minutes for a PR preview. Re-run CI **after** fixing
a bad/missing preview instead of overriding the check. The Netlify check is not
expected on push, dispatch or merge queue (those are not per-PR Netlify builds).
Before enabling a merge queue, verify its admission rules also enforce a green
PR `Quality`; do not treat a group run as proof of deployment parity. Fork PRs
without Clerk test secrets fail closed; move reviewed code to a trusted branch.
Never use `pull_request_target` to execute fork code with secrets.

## Performance and caches

The two Vitest projects, PostgreSQL, static, build, preview wait and smoke jobs
start independently. The smoke compiles its own build because Clerk's public key
is baked into the client. On that runner, compilation overlaps Chromium setup
and both outcomes must succeed. Chromium uses the headless shell; the tests stay
serial because they share an app and one mutable fixture. Don't shard that suite
until each shard owns its database and Clerk identity. Browser binaries, session
files, fetch caches, logs containing auth, full builds and test results are not
cached. pnpm's store and the ESLint, TypeScript and Webpack compiler caches use
separate namespaces. The synthetic and Clerk builds have distinct Webpack keys.
A cache miss never skips validation.

Baseline: [PR #106 run 47296712497](https://github.com/KrankMcCannon/wealth-pillar/actions/runs/47296712497):
Chromium smoke job 173 s (42 s Chromium setup, 84 s build + smoke); static
64 s; build 80 s; DOM unit 83 s; PostgreSQL 60 s. These are one run's job
durations, not p95. Compare GitHub job duration and step timings on cold and warm
runs; report CI wall time separately from compute minutes and Netlify wait.
Do not declare a speedup from one warm run or trade away coverage for it.

## Netlify and production jobs

The currently linked Supabase project reported PostgreSQL 17.4 and journal
versions 0 through 3 during the audit. CI exercises ordinary PostgreSQL 17
on a maintained image, not that exact managed patch and platform; the release
and preview gates are necessary for the remaining compatibility checks.

- CI and Netlify builds use Node 24 via `.nvmrc`; deployed Next server-handler
  metadata for preview and production reported `nodejs24.x`. Check the Functions
  runtime again after deploy; the Netlify CLI/build Node is not that evidence.
- In the Netlify project, declare independent `WP_PRODUCTION_SUPABASE_REF` and
  `WP_PREVIEW_SUPABASE_REF` (non-secret, Builds scope). Set `DATABASE_URL` separately
  for Production and Deploy Previews (Builds and Functions); never add an
  all-context production fallback. Branch Deploys, if enabled, use the same
  isolated target. Only `pool_user` DSNs for the approved Supabase project are
  accepted; never put the admin DSN in Netlify. Restrict preview access and use
  development Clerk keys, synthetic data and no production provider credentials.
- The build checks endpoint identity before opening a connection, then checks
  the required schema and SELECT privileges in a read-only transaction without
  fetching rows. Next embeds only the expected project fingerprint, not
  credentials. The server validates the actual runtime DSN against it before
  opening its pool. A scope mismatch fails closed even when the build was green.
- The market workflow only runs from the default branch and validates its
  runtime endpoint and schema before writing. Set the GitHub Actions
  `WP_PRODUCTION_SUPABASE_REF` repository variable to the same approved target.
  Protect production secrets with a production GitHub environment and branch
  rules when moving those secrets; the workflow's branch check is not a
  replacement for repository-level access controls.
- Prepare the isolated preview DB with the registered migrations and synthetic
  data. Use `pnpm db:verify:release` with a protected direct admin connection
  to confirm the full catalog, journal and zero pending migrations. Validate a
  real signed-in preview flow with test credentials and verify the production
  runtime binding separately. This is not permission to migrate production.
- In production, require explicit release approval after reconciling historical
  conflicts and rehearsing migrations on an authorized isolated environment.
  Deploy schema first; promote application and scheduled market code only after
  strict verification. Keep the existing app/schema untouched until then.

References: [GitHub required checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks),
[GitHub cache semantics](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching),
[Playwright CI](https://playwright.dev/docs/ci), [Playwright headless shell](https://playwright.dev/docs/browsers),
[Netlify deploy contexts](https://docs.netlify.com/deploy/deploy-types/deploy-previews/),
[Netlify Functions runtime](https://docs.netlify.com/build/functions/configuration/).
