-- n is a stable synthetic transaction ordinal, starting at 1.
with distribution as (
  select n, (n * 48271 + n / 97 * 257) % 1000 as group_sample,
    (n * 69621 + n / 89 * 101) % 1000 as user_sample,
    (n * 16807 + n / 83 * 149) % 1000 as date_sample
  from generate_series($1::bigint, $2::bigint) n
), source_data as (
  select n, case when group_sample < 600 then 0 else 1 + (group_sample % 15) end as g,
    case when user_sample < 420 then 0 else 1 + (user_sample % 7) end as u,
    case when n % 10 < 7 then 0 else 1 + (n / 7 % 11) end as category_no,
    case when date_sample < 650 then date '2026-11-18' - (n % 90)::int
      else date '2026-11-18' - (90 + (n % 640))::int end as accounting_day,
    case when n % 100 < 18 then 'transfer' when n % 100 < 45 then 'income' else 'expense' end as type
  from distribution
), accounts_data as (
  select *,
    case when n % 7 = 0 and u in (0, 1) then 16 else u end as source_no,
    case when type <> 'transfer' then null
      when n % 3 = 0 then u + 8
      when n % 3 = 1 then (u + 1) % 8
      else (u + 1) % 8 + 8 end as destination_no
  from source_data
)
insert into transactions (
  id, description, amount, type, category, date, account_id, to_account_id, user_id, group_id, created_at, updated_at
)
select md5('transaction:' || n)::uuid, 'Synthetic movement ' || n,
  (1 + n % 199999)::numeric / 100, type, 'fixture_' || g || '_' || category_no, accounting_day,
  md5('account:' || g || ':' || source_no)::uuid,
  case when destination_no is not null then md5('account:' || g || ':' || destination_no)::uuid end,
  md5('user:' || g || ':' || u)::uuid, md5('group:' || g)::uuid,
  case when n % 100 = 0 then null else
    (accounting_day::timestamp + ((n / 4) % 600000) * interval '1 microsecond') at time zone 'UTC' end,
  accounting_day::timestamp at time zone 'UTC'
from accounts_data
order by n;
