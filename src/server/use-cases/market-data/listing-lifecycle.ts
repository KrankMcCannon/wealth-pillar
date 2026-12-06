/**
 * Evidence-backed exceptions for optional maintenance of the symbol-keyed cache.
 * Never apply these to held assets, explicit targets, valuation, or historical data.
 */
const historicalListings = [
  {
    symbol: 'BTM',
    exchange: 'NASDAQ',
    company: 'Bitcoin Depot Inc.',
    tradingSuspendedDate: '2026-05-26',
    evidence: 'https://infomemo.theocc.com/infomemos?number=59035',
  },
] as const;

export const historicalOnlyCatalogSymbols: readonly string[] = historicalListings.map(
  (listing) => listing.symbol
);
