# Scheduled market refresh resilience

The free Twelve Data plan has per-minute and daily credits. This release adds
no provider, paid plan, environment variable, migration or manual database
operation. The existing per-attempt throttle (including retries), timeout,
24-minute job budget, and short database lease still apply. The verified
production target guard remains unchanged.

## Listing lifecycle and result policy

- Held assets, explicit targets and FX are mandatory. Never rewrite a symbol
  or price, delete historical cache, or treat an unverified lease/cache as
  a successful scheduled check. A zero-data result is not proof of delisting.
- Optional catalog sampling excludes only evidence-backed historical listings.
  Add an entry to `listing-lifecycle.ts` with old market and public source;
  this does not change valuation, snapshots or the stored data. For example,
  the exchange suspended the old Nasdaq BTM listing and the
  [OCC announced an OTC ticker change](https://infomemo.theocc.com/infomemos?number=59035).
  No automatic mapping to BTMCQ; [OTC coverage](https://support.twelvedata.com/en/articles/9935903-us-stock-market-data)
  is separately licensed. Remove the exception if the same symbol's current
  identity is verified and the optional catalog should use it again.
- Twelve Data supports [typed errors and quota limits](https://twelvedata.com/docs/introduction/libraries):
  missing/invalid credentials, entitlement, missing data, quota and transient
  failure are distinct. After bounded retries, authentication/quota failures
  defer subsequent requests to that provider and leave the run red. FX still
  attempts the separate source. Unknown optional failures also remain red,
  so provider outages cannot masquerade as an unsupported listing.
- The summary distinguishes refreshed, recently checked cache, failed and
  deferred, with safe reason counts and no raw provider errors, URLs, or
  portfolio tickers in the public workflow log. A freshly verified unchanged
  series remains unchanged; its observation date is never moved to today.

Validate with an isolated fixture before release. After merge, check a
default-branch market run: target and schema preflight, refresh summary,
and the existing complete-point portfolio snapshot step.
