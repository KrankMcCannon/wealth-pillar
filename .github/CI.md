# CI, preview and release gates

`Quality` is the required GitHub Actions check on `master`. It waits for static
checks, both complete Vitest projects, the complete isolated PostgreSQL 17 suite,
a production-mode build and a functional preview on the GitHub runner. An
absent, failing, cancelled or skipped required job is a failure, not a green
check. A manually dispatched run does not replace a PR run.

## Zero-cost functional preview

The preview runs the real Next app and Chromium against a fresh loopback-only
PostgreSQL 17 service on each run. It commits a synthetic legacy budget and
market quote at baseline `0003`, upgrades through the registered migrations,
then tests that the historical records survived using the real application
role. Browser checks use a real Clerk development session. No production
database, backup, credentials or provider settings are used; the disposable
service and synthetic fixtures do not survive the runner. No auth material,
financial fixtures or browser reports are published as artifacts.

| Check             | Evidence                                                                                                                                                 | Does not prove                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Unit / PostgreSQL | Nonempty reports, no skipped/failed cases, isolated DB                                                                                                   | Live Supabase catalog or data                                                                       |
| Isolated preview  | Committed upgrade, strict journal/catalog verification, production-mode Next server with `pool_user`, real Clerk development, nine or more browser cases | Netlify edge/runtime parity or a public preview URL. The two IndexedDB cases mock network outcomes. |
| Production build  | Deployable Next build with synthetic config                                                                                                              | Reachability, database migration status or actual Clerk keys                                        |

PRs run on GitHub's merge candidate. The same gate applies to code and
dependency updates, including Dependabot majors. The static job runs
`pnpm audit --audit-level high` on the entire lockfile (including test tooling).
Registry failures block the gate; the separately sourced SheetJS archive retains
its independent checksum and advisory checks. The account browser case confirms
the actual stored classification and default-account selection after reopening.

The desired classic protection is versioned in `.github/master-protection.json`.
To verify the live gate, the GitHub branch API exposes the required check name,
its GitHub App ID, and the enforcement level. Confirm `Quality` comes from
GitHub Actions (app 15368). Inspect the full protection endpoint with repository
administration access for strict/up-to-date enforcement and override settings.

The affected-file selector is no longer on the gating path: import graphs cannot
observe database, provider, configuration and runtime boundaries with enough
confidence to skip tests.
Fork PRs without Clerk development secrets fail closed; move reviewed code
to a trusted branch. Never use `pull_request_target` to execute fork code
with secrets.

Netlify Deploy Previews and Branch Deploys are intentionally skipped in tracked
configuration. They cannot fall back to the production database: even if a
preview build is forced, its deployment preflight rejects the context before
opening a connection. Confirm in Netlify site settings that production secrets
are scoped to Production only, not shared with PRs, and disable automatic
Deploy Previews and Branch Deploys there as defense in depth. This repository
does not change account settings. There is no persistent public preview URL.

## Performance and caches

The two Vitest projects, PostgreSQL, static, build and functional-preview jobs
start independently. The smoke compiles its own build because Clerk's public key
is baked into the client. On that runner, compilation overlaps Chromium setup
and both outcomes must succeed. Chromium uses the headless shell; the tests stay
serial because they share an app and one mutable fixture. Don't shard that suite
until each shard owns its database and Clerk identity. Browser binaries, session
files, fetch caches, logs containing auth, full builds and test results are not
cached. pnpm's store and the ESLint, TypeScript and Webpack compiler caches use
separate namespaces. The synthetic and Clerk builds have distinct Webpack keys.
The source fingerprint includes `proxy.ts` for Webpack. Dependency fingerprints
also include the pnpm workspace, vendored inputs and the local minimatch shim, so
these changes cannot reuse a cache under the old dependency prefix.
A cache miss never skips validation.

Baseline: [PR #106 run 47296712497](https://github.com/KrankMcCannon/wealth-pillar/actions/runs/47296712497):
Chromium smoke job 173 s (42 s Chromium setup, 84 s build + smoke); static
64 s; build 80 s; DOM unit 83 s; PostgreSQL 60 s. These are one run's job
durations, not p95. Compare GitHub job duration and step timings on cold and warm
runs; report CI wall time separately from compute minutes.
Do not declare a speedup from one warm run or trade away coverage for it.

## Netlify and production jobs

The currently linked Supabase project reported PostgreSQL 17.4 and journal
versions 0 through 3 during the audit. CI exercises ordinary PostgreSQL 17
on a maintained image, not that exact managed patch or platform. Verify the
real target and catalog before production promotion.

- CI and Netlify builds use Node 24 via `.nvmrc`; deployed Next server-handler
  metadata for preview and production reported `nodejs24.x`. Check the Functions
  runtime again after deploy; the Netlify CLI/build Node is not that evidence.
- In Netlify, set the non-secret `WP_PRODUCTION_SUPABASE_REF` in Production
  Builds. Scope `DATABASE_URL` to Production Builds and Functions only. No
  preview database or `WP_PREVIEW_SUPABASE_REF` is needed. Only `pool_user`
  DSNs for the approved Supabase project are accepted; never put the admin DSN
  in Netlify.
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
- Use `pnpm db:verify:release` with a protected direct admin connection to
  confirm the actual production catalog, journal and zero pending migrations
  before promotion. A successful CI preview does not authorize or perform live
  migrations and does not resolve historical production data conflicts.
- In production, require explicit release approval after reconciling historical
  conflicts and rehearsing migrations on an authorized isolated environment.
  Deploy schema first; promote application and scheduled market code only after
  strict verification. Keep the existing app/schema untouched until then.

References: [GitHub required checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks),
[GitHub cache semantics](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching),
[Playwright CI](https://playwright.dev/docs/ci), [Playwright headless shell](https://playwright.dev/docs/browsers),
[Netlify deploy contexts](https://docs.netlify.com/deploy/deploy-types/deploy-previews/),
[Netlify Functions runtime](https://docs.netlify.com/build/functions/configuration/).
