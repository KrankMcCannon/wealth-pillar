# Browser E2E tests

The browser suite uses a **real Clerk development session** and a disposable,
loopback-only PostgreSQL database named `wealth_pillar_e2e`. Fake cookies do not
bypass Clerk's server-side middleware. There are no conditional assertions or
silent skips when required controls/data are absent.

Create an empty local database named `wealth_pillar_e2e`. In an ignored `.env.e2e`
file, configure these variables (keep the values out of Git):

- `DATABASE_URL`: loopback connection to `wealth_pillar_e2e` with username
  `pool_user` and a disposable password. Setup creates the login.
- `E2E_DATABASE_ADMIN_URL`: `postgres` login for the same host, port and database.
  Only Playwright fixtures use it; the Next process receives only the runtime URL.
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`: development publishable key (`pk_test_`).
- `CLERK_SECRET_KEY`: development backend key (`sk_test_`).
- `E2E_USER_EMAIL`: an existing, dedicated user in that same Clerk instance.

No paid Clerk production instance is needed. The email sign-in helper creates a
test session using a backend sign-in ticket; it does not send an email or require
a password. The setup never creates/deletes Clerk users or changes their profiles.
Use a test user with no sign-in task/MFA requirements.

```sh
pnpm exec playwright install chromium
pnpm exec playwright test --project chromium --workers 1
```

Setup refuses a nonempty database. It commits a synthetic budget history and market quote at baseline `0003`, upgrades and verifies them using the application database role, then seeds accounts, categories, a paginated
ledger, recurring transactions and budget periods. Supabase auth helper functions are
local stubs; these browser tests exercise application permissions, not Supabase RLS.
The actual migration SQL, constraints, indexes and triggers are applied, so incompatible schema changes fail setup. Local runs clear the Next.js build cache. CI caches only Webpack compiler files
and never reuses cached application data, session files or test results.

Every browser receives an isolated context initialized from the setup session.
Mutation tests edit/delete only their own UUID-tagged transaction. Changes are checked
again after a page reload so optimistic UI alone cannot pass the test. Teardown removes
the owned local database contents and generated session files. Financial integrity and
concurrency are additionally covered by [the PostgreSQL suite](integration/README.md).

Authentication files, `.env.e2e`, Playwright reports and traces are ignored by Git.
The CI unit/integration workflow does not use these Clerk credentials. Run browser
E2E explicitly in the configured local environment.

## Required CI smoke

`pnpm run test:e2e:smoke` uses the existing real Clerk setup and local PostgreSQL
fixtures, runs Chromium with one worker, then tears down the fixture. It covers
persistent navigation, creating a transaction, editing/deleting a transaction,
the retired notification links and remaining Settings navigation, and two browser-only IndexedDB recovery checks.
The latter mock the network outcome and do not test server receipt resolution.
Creation and edits are checked immediately
and after reload. The full browser matrix remains a separate command.

The CI `Isolated application preview` job is required by `Quality`. It is only accessible inside the GitHub runner and is the only supported application preview. A failed, cancelled,
missing or skipped smoke job fails that gate. Configure repository secrets
`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, and `E2E_USER_EMAIL` using a
Clerk development instance and a dedicated existing test user. No production
`DATABASE_URL` secret is used: the job provisions PostgreSQL 17 locally and the
existing guard requires the database `wealth_pillar_e2e` on loopback.

The preflight fails explicitly if development credentials are missing; no passing
fallback or fake Clerk session is used. Secrets are not available to untrusted
fork PRs, so their smoke gate requires a reviewed branch in the repository.
Do not use `pull_request_target` to execute untrusted code with those credentials.
No session files or traces containing authentication data are uploaded by the job.

## Accessibility regressions

The required smoke includes `@axe-core/playwright` against rendered Home, the new
transaction dialog (including its open category picker), and Reports on phone
and tablet widths. It uses the same synthetic fixtures and existing isolated
database as the other smoke cases. Run just this case with:

```sh
pnpm run test:e2e:smoke --grep 'checks WCAG'
```

The measured baseline for these states is zero violations. The smoke fails on
any detected WCAG A/AA violation and reports the state, rule and DOM target.
Do not disable a rule or add a blanket exclusion to get a green run. Review
findings axe cannot decide manually. This scan does not replace keyboard,
focus, reflow or VoiceOver checks and is not a WCAG conformance assessment.


## U5: WebKit qualification and physical-device checklist

Use the same isolated database and dedicated Clerk development user as above.
The optional qualification does not replace the required Chromium CI smoke:

```sh
pnpm exec playwright install chromium webkit
pnpm run test:e2e:webkit
```

The phone project reuses the Home/form/Reports axe scan, narrow signed amounts,
draft protection/focus, and report drill-down. It also checks the decimal input
hint, Italian comma entry, category selection and discard by emulated touch.
The tablet project uses the iPad profile and checks report entry points at 200%
root text with dark theme and reduced motion. WebKit runs in local Playwright,
not the installed iOS Safari app. A successful run does not verify the native
keyboard, VoiceOver narration or tap ergonomics.

For a real-device pass, use an authorized test build with a disposable dataset;
do not create fake financial activity in the user's live household:

| Device | Check | Pass condition |
| --- | --- | --- |
| iPhone, Safari, portrait | Home → new transaction; amount with comma, category sheet, cancel with draft | Native decimal keyboard is usable, focus/scroll leave the field and the action visible, the draft survives Keep editing and short/long amounts are not split. |
| iPhone, Safari + VoiceOver | Landmarks and five tabs, category, draft confirmation, report period disclosure | Labels and states are announced once; focus stays in the active sheet, returns to its opener, and navigation works without seeing color or icons. |
| iPad, Safari, portrait and landscape | Home and Reports in IT/EN; larger text, dark theme and reduced motion | No horizontal page scroll; date comparison, budget cycles and return paths remain visible and understandable independently. |
| iPhone or iPad, slow/offline test network | An interrupted edit or save, empty result and reload | Unconfirmed is not displayed as saved; recovery does not offer a blind second submission. Pause/resume status is distinguishable from a recorded transaction. |

Record device, iOS/iPadOS version, locale, scenario and outcome. Keep physical
device results separate from automated WebKit/axe results. The global 404
regression checks an unmatched URL in both languages: HTTP 404, a main
landmark, and recovery to the Home page in the same language.
