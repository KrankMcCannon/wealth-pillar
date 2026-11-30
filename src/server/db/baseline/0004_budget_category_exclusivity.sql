SET LOCAL ROLE postgres;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

LOCK TABLE public.budget_periods, public.budgets, public.budget_categories
  IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE overlap_count bigint;
BEGIN
  SELECT count(*) INTO overlap_count
  FROM (
    SELECT b.user_id, bc.category_key
    FROM public.budget_categories bc
    JOIN public.budgets b ON b.id = bc.budget_id
    GROUP BY b.user_id, bc.category_key
    HAVING count(DISTINCT b.id) > 1
  ) conflicts;

  IF overlap_count > 0 THEN
    RAISE EXCEPTION 'Budget category exclusivity preflight failed: % overlapping owner/category assignments need an explicit mapping', overlap_count
      USING ERRCODE = '23505';
  END IF;
END $$;

ALTER TABLE public.budgets
  ADD CONSTRAINT budgets_user_id_id_key UNIQUE (user_id, id);

ALTER TABLE public.budget_categories
  ADD COLUMN user_id uuid;

UPDATE public.budget_categories bc
SET user_id = b.user_id
FROM public.budgets b
WHERE b.id = bc.budget_id;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id IS NULL) THEN
    RAISE EXCEPTION 'Budget category owner backfill is incomplete';
  END IF;
END $$;

ALTER TABLE public.budget_categories
  ALTER COLUMN user_id SET NOT NULL,
  ADD CONSTRAINT budget_categories_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
  ADD CONSTRAINT budget_categories_user_budget_fkey
    FOREIGN KEY (user_id, budget_id)
    REFERENCES public.budgets(user_id, id) ON DELETE CASCADE;

CREATE UNIQUE INDEX budget_categories_user_category_key
  ON public.budget_categories(user_id, category_key);

CREATE OR REPLACE FUNCTION public.sync_legacy_associations()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'accounts' THEN
    DELETE FROM public.account_users WHERE account_id = NEW.id;
    INSERT INTO public.account_users
      SELECT NEW.id, x.id, x.position
      FROM unnest(NEW.user_ids) WITH ORDINALITY AS x(id, position);
  ELSIF TG_TABLE_NAME = 'recurring_transactions' THEN
    DELETE FROM public.recurring_users WHERE recurring_id = NEW.id;
    INSERT INTO public.recurring_users
      SELECT NEW.id, x.id::uuid, x.position
      FROM unnest(NEW.user_ids) WITH ORDINALITY AS x(id, position);
  ELSE
    DELETE FROM public.budget_categories WHERE budget_id = NEW.id;
    INSERT INTO public.budget_categories (budget_id, category_key, position, user_id)
      SELECT NEW.id, x.key, x.position, NEW.user_id
      FROM jsonb_array_elements_text(NEW.categories)
        WITH ORDINALITY AS x(key, position);
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS budgets_associations ON public.budgets;
CREATE TRIGGER budgets_associations
  AFTER INSERT OR UPDATE OF categories, group_id, user_id ON public.budgets
  FOR EACH ROW EXECUTE FUNCTION public.sync_legacy_associations();

DO $$
DECLARE
  malformed_count bigint;
  overlap_count bigint;
BEGIN
  SELECT count(*) INTO malformed_count
  FROM public.budget_periods p
  WHERE p.budgets_snapshot IS NOT NULL
    AND jsonb_typeof(p.budgets_snapshot) NOT IN ('array', 'null');

  IF malformed_count > 0 THEN
    RAISE EXCEPTION 'Historical budget snapshot preflight failed: % non-array snapshots need review', malformed_count;
  END IF;

  SELECT count(*) INTO malformed_count
  FROM public.budget_periods p
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(p.budgets_snapshot) = 'array'
      THEN p.budgets_snapshot ELSE '[]'::jsonb END
  ) item(value)
  WHERE jsonb_typeof(item.value) <> 'object'
    OR nullif(item.value->>'id', '') IS NULL
    OR jsonb_typeof(item.value->'categories') <> 'array';

  IF malformed_count > 0 THEN
    RAISE EXCEPTION 'Historical budget snapshot preflight failed: % malformed budget entries need review', malformed_count;
  END IF;

  SELECT count(*) INTO overlap_count
  FROM (
    SELECT p.id, category.category_key
    FROM public.budget_periods p
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(p.budgets_snapshot) = 'array'
        THEN p.budgets_snapshot ELSE '[]'::jsonb END
    ) item(value)
    CROSS JOIN LATERAL jsonb_array_elements_text(item.value->'categories') category(category_key)
    GROUP BY p.id, category.category_key
    HAVING count(*) > 1
  ) conflicts;

  IF overlap_count > 0 THEN
    RAISE EXCEPTION 'Historical budget category preflight failed: % period/category overlaps need an explicit mapping', overlap_count
      USING ERRCODE = '23505';
  END IF;
END $$;

CREATE TABLE public.budget_period_categories (
  period_id uuid NOT NULL REFERENCES public.budget_periods(id) ON DELETE CASCADE,
  budget_id text NOT NULL,
  category_key text NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  CONSTRAINT budget_period_categories_pkey PRIMARY KEY (period_id, category_key),
  CONSTRAINT budget_period_categories_period_budget_position_key
    UNIQUE (period_id, budget_id, position)
);
CREATE INDEX budget_period_categories_budget
  ON public.budget_period_categories(period_id, budget_id);
ALTER TABLE public.budget_period_categories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.budget_period_categories FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.budget_period_categories TO pool_user, service_role;

CREATE FUNCTION public.sync_budget_period_categories()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.budget_period_categories WHERE period_id = NEW.id;
  IF NEW.budgets_snapshot IS NOT NULL
    AND jsonb_typeof(NEW.budgets_snapshot) NOT IN ('array', 'null') THEN
    RAISE EXCEPTION 'Budget period snapshot must be an array or null';
  END IF;
  IF NEW.budgets_snapshot IS NOT NULL AND jsonb_typeof(NEW.budgets_snapshot) = 'array' THEN
    INSERT INTO public.budget_period_categories(period_id, budget_id, category_key, position)
      SELECT NEW.id, item.value->>'id', category.category_key, category.position::integer
      FROM jsonb_array_elements(NEW.budgets_snapshot) item(value)
      CROSS JOIN LATERAL jsonb_array_elements_text(item.value->'categories')
        WITH ORDINALITY category(category_key, position);
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.sync_budget_period_categories() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_budget_period_categories() TO pool_user, service_role;
CREATE TRIGGER budget_period_categories_sync
  AFTER INSERT OR UPDATE OF budgets_snapshot ON public.budget_periods
  FOR EACH ROW EXECUTE FUNCTION public.sync_budget_period_categories();

INSERT INTO public.budget_period_categories(period_id, budget_id, category_key, position)
  SELECT p.id, item.value->>'id', category.category_key, category.position::integer
  FROM public.budget_periods p
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(p.budgets_snapshot) = 'array'
      THEN p.budgets_snapshot ELSE '[]'::jsonb END
  ) item(value)
  CROSS JOIN LATERAL jsonb_array_elements_text(item.value->'categories')
    WITH ORDINALITY category(category_key, position);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.budget_categories bc
    JOIN public.budgets b ON b.id = bc.budget_id
    WHERE bc.user_id IS DISTINCT FROM b.user_id
  ) THEN
    RAISE EXCEPTION 'Budget category ownership verification failed';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.budget_periods p
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(p.budgets_snapshot) = 'array'
        THEN p.budgets_snapshot ELSE '[]'::jsonb END
    ) item(value)
    CROSS JOIN LATERAL jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(item.value->'categories') = 'array'
        THEN item.value->'categories' ELSE '[]'::jsonb END
    ) category(category_key)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.budget_period_categories x
      WHERE x.period_id = p.id
        AND x.budget_id = item.value->>'id'
        AND x.category_key = category.category_key
    )
  ) OR EXISTS (
    SELECT 1
    FROM public.budget_period_categories x
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.budget_periods p
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(p.budgets_snapshot) = 'array'
          THEN p.budgets_snapshot ELSE '[]'::jsonb END
      ) item(value)
      CROSS JOIN LATERAL jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(item.value->'categories') = 'array'
          THEN item.value->'categories' ELSE '[]'::jsonb END
      ) category(category_key)
      WHERE p.id = x.period_id
        AND item.value->>'id' = x.budget_id
        AND category.category_key = x.category_key
    )
  ) THEN
    RAISE EXCEPTION 'Budget period category backfill verification failed';
  END IF;
END $$;

CREATE OR REPLACE VIEW public.category_usage_stats
WITH (security_invoker = true)
AS
WITH budget_category_usage AS (
  SELECT category_key, count(*) AS usage_count
  FROM public.budget_categories
  GROUP BY category_key
), transaction_category_usage AS (
  SELECT category AS category_key, count(*) AS usage_count
  FROM public.transactions
  WHERE category IS NOT NULL
  GROUP BY category
)
SELECT c.id,
       c.key,
       c.label,
       c.icon,
       c.color,
       coalesce(budget_category_usage.usage_count, 0::bigint)
         + coalesce(transaction_category_usage.usage_count, 0::bigint) AS total_usage,
       coalesce(budget_category_usage.usage_count, 0::bigint) AS budget_usage,
       coalesce(transaction_category_usage.usage_count, 0::bigint) AS transaction_usage
FROM public.categories c
LEFT JOIN budget_category_usage ON c.key = budget_category_usage.category_key
LEFT JOIN transaction_category_usage ON c.key = transaction_category_usage.category_key;
