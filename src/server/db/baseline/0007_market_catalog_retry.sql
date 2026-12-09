-- Scheduling metadata never changes the age or values of verified quotes.
ALTER TABLE public.market_data_cache
  ADD COLUMN catalog_last_attempt_at timestamptz,
  ADD COLUMN catalog_retry_at timestamptz,
  ADD COLUMN catalog_gap_count integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT market_data_catalog_gap_count_range CHECK (catalog_gap_count BETWEEN 0 AND 5);

CREATE INDEX idx_market_data_catalog_rotation ON public.market_data_cache
  ((greatest(catalog_last_attempt_at, last_checked_at)) ASC NULLS FIRST, symbol);
