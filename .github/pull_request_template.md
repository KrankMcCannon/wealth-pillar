## Summary

<!-- What changed and why? Link the issue or decision, if applicable. -->

## Verification

<!-- List the checks that ran and their results. Call out anything you could not verify. -->

## UI / UX review

Review affected flows against the [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines) and the project’s [design rules](https://github.com/KrankMcCannon/wealth-pillar/blob/master/DESIGN.md).

- [ ] This PR does not change user-facing behavior or UI. Mark the checks below **N/A** and briefly explain why.

For user-facing changes, check what applies and explain any exceptions:

- [ ] **Flow and layout:** Verified the affected tasks at phone and tablet sizes and noted whether touch was tested on a device or emulated. Actions are easy to find and tap; text, amounts and controls stay visible at narrow widths and when zoomed.
- [ ] **Accessible interaction:** Tested keyboard navigation, visible and unobscured focus, and focus return after dialogs or drawers close. Controls have accessible names; checked the changed flow with VoiceOver when possible and noted what was not tested.
- [ ] **Financial clarity:** Labels and colours convey the same meaning without relying on colour alone. Signs, dates, period comparisons and empty states are understandable; Italian and English stay aligned.
- [ ] **Feedback and recovery:** Checked relevant loading, empty, error and success states. Users know when a save completes or fails, what to do next, and cannot accidentally submit twice.
- [ ] **Evidence:** Added screenshots or a short recording when helpful, using synthetic data. Reported relevant Playwright accessibility results and manual checks separately.
