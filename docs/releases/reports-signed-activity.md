# Reports: signed activity, not balance-driven UI

The December 6 review identified one root cause: using a money amount to decide
whether there is anything to show or open. The live read model now carries
`{ total, contributionCount }`. SQL buckets preserve the original sign and
count the underlying rows. The domain classifier attributes each contribution
once, sums exact integer cents and converts only at the presentation boundary.

| Projection                              | Meaning                                                                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Period overview                         | Gross cash inflows and outflows, and their net. No change.                                                                                                                                       |
| Category ranking, comparison and detail | Category expense minus explicit expense reversals. Personal scope retains outgoing split transfers and historical debit adjustments; group scope excludes internal transfers and income entries. |
| Live budget cycles                      | Existing budget-leg semantics. A zero-net category with activity remains visible. Frozen totals, allocation and flooring rules are unchanged.                                                    |

An ordinary refund recorded as income is still an inflow. In the absence of an
explicit reversal, neither text nor a category alias proves it offsets a
particular expense. Do not reclassify persisted entries in this read model.
Comparison deltas reconcile to the same category projections as the details;
the comparison of **cash balance** is calculated independently on the same
two windows. The UI displays debits with a minus sign, credits with a plus
sign, and compensated amounts as neutral zero. Only prose that explicitly
states «more» or «less» uses a magnitude without a sign.

## Scale and consistency

- The report continues to return one scoped projection from one bounded SQL
  statement; no extra count query, full transaction download, or per-category
  round trip. Comparison payload grows with category cardinality, not ledger
  rows. Only the first three are rendered until expanded.
- Ranking shares are based only on positive net categories. Credits and zero
  never become spending shares; collapsed amounts refer only to actual hidden
  categories, not a synthetic balance inferred from unrelated cash totals.
- The drill-down uses the same contribution classifier and a read-only
  repeatable-read snapshot for its totals and bounded keyset page. Its SQL
  candidate filters are deliberately broader than the business classifier.
  Cursors are metric-scoped; old gross-category cursors must restart on page 1.
- Preserve PostgreSQL `numeric`/integer amounts and keep count orthogonal to
  `SUM` (see [PostgreSQL 17 aggregate functions](https://www.postgresql.org/docs/17/functions-aggregate.html)).
  If real plans show the existing scoped scans becoming a bottleneck, measure
  with the R3 fixture first. A pre-aggregated server-side read model can then
  retain the same sign-aware counts and reconcile to the ledger. Do not add a
  cache, materialized view, or index without measuring the hot query and
  deciding its freshness and invalidation contract.

No schema migration, data backfill or write path change is required.
