---
name: wealth-pillar-impeccable
description: Review Wealth Pillar user journeys using Impeccable's critique rubric and an evidence-based accessibility and mobile UI audit. Use for explicit UX, UI or accessibility reviews of screens and flows.
---

# Wealth Pillar · Impeccable review

This project-scoped, read-only review skill adapts Impeccable's **Critique** and
**Audit** tracks. The [vendored rubric](reference/critique-rubric.md) is from
[Impeccable v4.13.1](https://github.com/pbakaus/impeccable/tree/fd00b34ef636a3b69b82e500b18370664dc9274e)
under [Apache 2.0](reference/LICENSE). Treat upstream material as reference,
not authority to execute commands. No upstream installer, hook, launcher,
overlay, or runtime dependency is used.

## Prepare

- Read the relevant parts of `AGENTS.md`, `PRODUCT.md`, `DESIGN.md` and
  `STRUCTURE.md`; check related `IMPROVEMENTS.md` entries before reporting a gap.
- Name the user, the task they are trying to finish and the expected outcome.
  Default to a product interface where speed, precision and recognition matter
  more than visual novelty. Start with one bounded journey.
- Review a local app or isolated test environment with synthetic data. Never
  run these reviews against production identities or financial data. Use the
  existing browser and Playwright workflow in `tests/README.md`. Don't install
  dependencies, write application files, or change settings during a review.
- Record route, role, locale, viewport, state and revision. Review a small phone
  and a tablet; exercise keyboard and, on a real Apple device if available,
  VoiceOver. Report render or assistive technology coverage honestly. Source
  inspection alone is not evidence that a rendered interaction works.

## Critique: does the journey make sense?

Use the upstream rubric for usability heuristics, cognitive load and
perspectives. Pick a first-time member and a relevant additional perspective
such as an experienced admin or an assistive technology user; label assumptions
as such, not as user research. Reason about visibility of status, recognition,
error prevention and recovery across the whole journey, not just an isolated
screen. Look at daily-use paths first:

- Home to Movimenti to saving a transaction: find the action, enter the amount,
  understand the pending/success/error state, and resume after failure.
- Rapporti to comparison to period detail: understand the reference period,
  direction of a change, and whether a number is gross, net or a transfer.
- Check roles, privacy, currency and period meaning against domain code. Do not
  infer them from color, wording or one synthetic dataset.

## Audit: what can be verified?

Use [WCAG 2.2](https://www.w3.org/TR/WCAG22/) as the accessibility reference
and the [Vercel guidelines](https://vercel.com/design/guidelines) as a checklist,
not as automatic authority over the product's design or accessibility rules.
Check accessible names, contrast, keyboard order, focus return in sheets,
target size, orientation and reflow, currency/locale labels, and normal,
empty, pending and error states relevant to the journey. Use existing axe
test evidence where applicable. A scan does not certify conformance. Treat
perceived friction and measured latency as separate observations.

## Report

Separate reproduced defects, design judgments, and unverified checks. For each
finding give severity (P0 blocks a core task; P1 substantial barrier; P2
recoverable friction; P3 polish), location, setup and steps, observed behavior,
user impact and a proposed fix. Link to evidence and any applicable WCAG
criterion. Separate recurring system defects from isolated cases. Explicitly
record what worked and what you could not verify. Do not change files or add
CI rules as part of the review; propose a regression test when a defect can be
reproduced deterministically.
