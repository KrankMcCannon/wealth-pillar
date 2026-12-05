# R1: explain totals with authorized contributions

R1 retains current routes and navigation, with dedicated detail routes for
Report categories and reserve flows. Active budget and closed-period details
reuse their existing routes. No DDL, journal change, data backfill or new
production secret is required.

## Accounting and visibility

- Reports category ranking measures **gross outflows**, not budget utilization.
  The household view ranks external expenses. The person view uses positive
  cash legs of the canonical classifier, including the person's share of a
  split transfer; a normal refund remains an inflow. Overview and detail share
  that rule, category aliases, business dates and exact cents. Do not compare
  the category gross total to the signed budget net.
- Reserve shows only crossings of the spendable/reserve boundary, with
  deposits positive and withdrawals negative. Ordinary transfers do not enter
  it. The legacy generic reserve list retains ordinary owner-level access for
  members; the report opens the dedicated financial projection, not editable
  ledger rows.
- A budget uses signed **budget** legs: refunds/credits can reduce spend,
  eligible transfers can contribute, and the budget's displayed spent amount
  is floored at zero. Net contributions are still shown signed. A period's
  saved figure is explicitly distinguished from live categories and rows.
  A saved aggregate without historical row identities is not reconstructed
  from today's records or presented as a link to those records.
- Server checks group and subject before reading financial rows. Attribution
  does not grant access to the counterparty's account, balance, description,
  or mutation capability. Financial detail only exposes the minimum row
  information; the normal registry remains the editing surface. An ordinary
  budget movement may offer an edit link only under existing ownership rules.
- Aggregate and page use a single read-only PostgreSQL repeatable-read
  transaction where they need to reconcile. Separate navigations recalculate
  the current ledger; the detail is not a permanent snapshot of the overview.
  A bounded scan may leave further pages, and capped aggregates are reported
  unavailable rather than presented as a correct partial total.
- Keyset order retains full PostgreSQL microseconds and explicit null ordering.
  URL cursors are encrypted and authenticated, bound to group, viewer, metric
  and selected filters. A cursor can never grant access to a scope; the
  request is reauthorized. The encryption key is domain-separated from the
  existing server-only Clerk credential; rotation invalidates old cursors,
  which can be reset by returning to the first page.

## Verification and release

- `pnpm typecheck` and `pnpm test:integration` on PostgreSQL 17 with the existing
  disposable `wealth_pillar_test` setup.
- CI Chromium runs the Report → category contributions → Back path against
  the isolated seed with real Clerk development auth. No production traffic.
- Validate signed rows with split transfers and refunds, pagination under
  equal business dates / microseconds, and tenant/state authorization. Do not
  add a new index until plans and the R0 baseline justify it.
- Reverting R1 restores previous screens without rolling back PostgreSQL.
  Do not undo a historical correction just to revert presentation.
