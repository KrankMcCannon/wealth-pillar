# UX audit follow-through

## Product boundary

Retire bank-notification ingestion end to end: no UI, public endpoint, parser,
review commands or merchant-learning behavior. The ledger, ordinary feedback
messages and statement/file import stay. Do not remove historical database
objects in the same rollout; see [retirement notes](../bank-notifications.md).
No migration, production credentials or configuration change is needed for
this release.

## Ownership and behavior

- Form controls own label/help/error/focus wiring. The form surface owns
  dirty-close and viewport behavior. Typed feature drafts own financial defaults
  and validation: preserve a valid selection, invalidate only when the
  permitted scope changes. Server commands still enforce permissions and money
  semantics; a frontend default does not authorize an account.
- File imports and member transfers own their distinct intent and review
  screens. Reuse the durable operation registry and its authoritative receipts.
  Result unknown is not rejected; never turn a retry into a new mutation.
  Neither import file contents nor the preview rows are stored in the browser's
  operation journal. After reload, check the existing receipt. Without the
  original payload or authoritative terminal result, fail closed rather than
  presenting a safe-to-resend claim.
- Reports keeps the primary tab. It links to separate comparison, category
  and cycle routes. Only the overview ranking preview is returned there; its
  percentage basis still uses every relevant positive category. Overview
  and full category list query one ledger window; the cycle index does not
  read ledger windows at all. Budget-cycle detail reads the selected authorized
  scope on the server and ignores stale responses after a filter change.
  Legacy `periods=open` URLs lead to the dedicated cycle view. Report links
  and back paths preserve scope and financial dates; ledger classification
  and the rules for aligned calendar comparisons do not change.
- Clerk verification and profile sync are separate states. The app never
  labels an internal pending group invitation as an email that was sent.
  Investment forecasts parse a locale-aware draft, expose bounds through
  errors instead of clamping silently and offer a textual result.
- First-use validation leads to the first field requiring attention;
  recoverable auth boundaries use the Next retry path and localized copy.

## Verification and release

- Focused tests cover success, rejection and ambiguity, interrupted reads,
  restoration/focus, locale-specific amounts and an existing legacy
  transaction's identity and balance surviving feature retirement.
- Required CI is the proof for real Clerk authentication and browser flows
  on synthetic data. Firefox/physical iPhone and VoiceOver are not implied
  by DOM or Chromium coverage.
- Continue to phase larger research recommendations separately, for example
  a dedicated directory for group invitations or a broader Home hierarchy
  redesign. Do not add a second form system, queue, ledger database, or
  generic workflow engine for these changes.
