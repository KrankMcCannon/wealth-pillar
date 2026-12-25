SET LOCAL ROLE postgres;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.accounts ADD COLUMN archived_at timestamptz;
ALTER TABLE public.accounts ADD CONSTRAINT accounts_archived_zero_balance
  CHECK (archived_at IS NULL OR coalesce(balance, 0) = 0);
-- Existing visibility associations do not prove management authority.
-- Legacy accounts remain pending recovery by a group administrator.
CREATE TABLE public.account_managers (
  account_id uuid NOT NULL,
  user_id uuid NOT NULL,
  group_id uuid NOT NULL,
  CONSTRAINT account_managers_pkey PRIMARY KEY (account_id, user_id),
  CONSTRAINT account_managers_account_fkey FOREIGN KEY (account_id, group_id)
    REFERENCES public.accounts(id, group_id) ON DELETE CASCADE,
  CONSTRAINT account_managers_user_fkey FOREIGN KEY (user_id, group_id)
    REFERENCES public.users(id, group_id) ON DELETE CASCADE
);
CREATE INDEX account_managers_user_idx ON public.account_managers(user_id, group_id);
ALTER TABLE public.account_managers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_managers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_managers TO pool_user, service_role;

-- New ledger entries cannot use archived accounts. Existing entries may be
-- corrected if the final stored balance remains zero.
CREATE FUNCTION public.guard_archived_account_use() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.account_id IS NOT DISTINCT FROM OLD.account_id
    AND NEW.to_account_id IS NOT DISTINCT FROM OLD.to_account_id THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.accounts
    WHERE id IN (NEW.account_id, NEW.to_account_id)
    ORDER BY id FOR NO KEY UPDATE;
  IF EXISTS (SELECT 1 FROM public.accounts
    WHERE id IN (NEW.account_id, NEW.to_account_id) AND archived_at IS NOT NULL) THEN
    RAISE EXCEPTION 'ACCOUNT_ARCHIVED' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_archived_account_use() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER transaction_archived_account_guard
  BEFORE INSERT OR UPDATE OF account_id, to_account_id ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_archived_account_use();

-- Retain a non-authenticating reference for immutable shared ledger entries.
-- The last known name is historical attribution and may differ from the
-- name at the time of an older movement.
ALTER TABLE public.users ADD COLUMN deleted_at timestamptz;
ALTER TABLE public.users ADD COLUMN historical_name text;
ALTER TABLE public.users ADD COLUMN deleted_clerk_hash text;
ALTER TABLE public.users ADD CONSTRAINT users_deleted_clerk_hash_key UNIQUE (deleted_clerk_hash);
ALTER TABLE public.users ADD CONSTRAINT users_deleted_identity_check CHECK (
  deleted_at IS NULL OR (clerk_id IS NULL AND default_account_id IS NULL
    AND deleted_clerk_hash IS NOT NULL AND historical_name IS NOT NULL)
);
