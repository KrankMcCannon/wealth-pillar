/** @type {Array<[string, string]>} */
// One contract for selecting the core browser flows and checking the report.
export const smokeCases = [
  [
    'transactions.spec.ts',
    'switches ledger panels over the network and preserves each view history on tablet',
  ],
  ['transactions.spec.ts', 'keeps recurring URL filters and supports pause, undo and reload'],
  [
    'member-transfers.spec.ts',
    'records an opted-in member transfer without publishing the private destination',
  ],
  ['first-use-ux.spec.ts', 'keeps a main landmark and recovery link on 404 pages'],
  [
    'first-use-ux.spec.ts',
    'offers first movement and budget guidance without requiring another onboarding step',
  ],
  ['accessibility.spec.ts', 'keeps sign-in and sign-up accessible before authentication'],
  ['accessibility.spec.ts', 'opens Accounts from the keyboard and restores focus after editing'],
  ['accessibility.spec.ts', 'audits dashboard surfaces at phone, enlarged text and tablet widths'],
  [
    'accessibility.spec.ts',
    'checks WCAG A and AA regressions in Home, new transaction and Reports',
  ],
  [
    'accounts.spec.ts',
    'persists account defaults and preserves the saved classification on reopen',
  ],
  [
    'budgets.spec.ts',
    'compares a renamed envelope using the saved cycle and opens read-only history',
  ],
  ['budgets.spec.ts', 'keeps cycle management available after deleting every envelope'],
  [
    'investments.spec.ts',
    'opens dedicated investment analysis and returns to the same perspective',
  ],
  ['reports.spec.ts', 'keeps report bounds on category drill-down and return'],
  [
    'dashboard-navigation.spec.ts',
    'keeps the Home perspective when opening budget detail and works on phone and tablet',
  ],
  [
    'dashboard-navigation.spec.ts',
    'opens account activity, filtered history and the existing edit form while preserving the member',
  ],
  ['dashboard-navigation.spec.ts', 'keeps bottom navigation mounted while switching tabs'],
  ['modals.spec.ts', 'ignores retired bank notification links and leaves settings usable'],
  ['modals.spec.ts', 'loads category usage on demand and keeps a used category protected'],
  ['modals.spec.ts', 'registers an invitation without email delivery and lists it after reload'],
  ['pending-operations.spec.ts', 'retains the same pending operation across two tabs and reload'],
  [
    'pending-operations.spec.ts',
    'blocks a different command in the same slot after reload without persisting payloads',
  ],
  ['transactions.spec.ts', 'protects an unsaved transaction and returns focus to the opener'],
  ['transactions.spec.ts', 'keeps signed amounts indivisible on narrow ledger and Home rows'],
  ['transactions.spec.ts', 'creates a transaction and keeps it after a reload'],
  [
    'transactions.spec.ts',
    'updates its own transaction, cancels deletion and then deletes it persistently',
  ],
  ['transactions.spec.ts', 'imports a CSV on its own page and returns to the same ledger filters'],
];
