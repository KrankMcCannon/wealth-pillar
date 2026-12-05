SET LOCAL ROLE postgres;

-- Opt-in is per user and per group. No production data is backfilled.
CREATE TABLE public.member_transfer_settings (
  user_id uuid PRIMARY KEY,
  group_id uuid NOT NULL,
  account_id uuid NOT NULL,
  CONSTRAINT member_transfer_settings_user_fkey FOREIGN KEY (user_id, group_id)
    REFERENCES public.users(id, group_id) ON DELETE CASCADE,
  CONSTRAINT member_transfer_settings_account_fkey FOREIGN KEY (account_id, group_id)
    REFERENCES public.accounts(id, group_id) ON DELETE CASCADE
);
CREATE INDEX member_transfer_settings_group_idx ON public.member_transfer_settings(group_id, user_id);
CREATE INDEX member_transfer_settings_account_idx ON public.member_transfer_settings(account_id, group_id);
ALTER TABLE public.member_transfer_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_transfer_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_transfer_settings TO pool_user, service_role;

-- Reserved system category, not allocated to any envelope.
INSERT INTO public.groups(id,name,user_ids)
  VALUES('00000000-0000-0000-0000-000000000000','Categorie di sistema',ARRAY[]::uuid[])
  ON CONFLICT (id) DO NOTHING;
INSERT INTO public.categories(key,label,icon,color,group_id)
  VALUES('wp_member_transfer','Trasferimenti tra membri','ArrowLeftRight','#555555','00000000-0000-0000-0000-000000000000');

-- A stable, opt-in marker; legacy transfers remain untouched.
ALTER TABLE public.transactions ADD COLUMN member_transfer_recipient_id uuid;
ALTER TABLE public.transactions ADD CONSTRAINT member_transfer_has_two_parties
  CHECK (member_transfer_recipient_id IS NULL OR (
    type = 'transfer' AND user_id IS NOT NULL AND user_id <> member_transfer_recipient_id
    AND to_account_id IS NOT NULL AND account_id <> to_account_id AND amount > 0
    AND recurring_series_id IS NULL AND import_hash IS NULL
  )) NOT VALID;
ALTER TABLE public.transactions ADD CONSTRAINT member_transfer_recipient_fkey
  FOREIGN KEY (member_transfer_recipient_id, group_id) REFERENCES public.users(id, group_id)
  NOT VALID;

-- Ordinary CRUD, account deletion and old writers may not remove/rewrite a leg.
CREATE FUNCTION public.protect_member_transfer() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  -- Group-wide erasure keeps its existing cascade. Ordinary CRUD is not an erasure.
  IF OLD.member_transfer_recipient_id IS NOT NULL THEN
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.groups WHERE id=OLD.group_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'MEMBER_TRANSFER_IMMUTABLE' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.member_transfer_recipient_id IS NOT NULL THEN
    RAISE EXCEPTION 'MEMBER_TRANSFER_IMMUTABLE' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_member_transfer() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER member_transfer_immutable BEFORE UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.protect_member_transfer();

-- Reclassification, owner change or group change invalidates prior consent.
CREATE FUNCTION public.reset_member_transfer_consent() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  DELETE FROM public.member_transfer_settings WHERE account_id=OLD.id AND group_id=OLD.group_id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.reset_member_transfer_consent() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER account_transfer_consent_reset
  BEFORE UPDATE OF user_ids, liquidity, type, group_id ON public.accounts
  FOR EACH ROW WHEN (OLD.user_ids IS DISTINCT FROM NEW.user_ids
    OR OLD.liquidity IS DISTINCT FROM NEW.liquidity
    OR OLD.type IS DISTINCT FROM NEW.type OR OLD.group_id IS DISTINCT FROM NEW.group_id)
  EXECUTE FUNCTION public.reset_member_transfer_consent();
