-- Additive expansion. NULL means verification is unknown, not that a quote is new.
ALTER TABLE public.market_data_cache
  ADD COLUMN last_checked_at timestamptz,
  ADD COLUMN refresh_lease_until timestamptz,
  ADD COLUMN refresh_lease_id uuid;
