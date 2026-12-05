-- All identifiers and amounts are synthetic and deterministic.
insert into groups (id, name)
select md5('group:' || g)::uuid, 'Fixture group ' || g
from generate_series(0, 15) g;

insert into users (id, group_id, role, name, email, clerk_id)
select md5('user:' || g || ':' || u)::uuid, md5('group:' || g)::uuid,
  case when u = 0 then 'admin' else 'member' end, 'Fixture user ' || u,
  format('wp-fixture-%s-%s@example.test', g, u), format('synthetic_%s_%s', g, u)
from generate_series(0, 15) g cross join generate_series(0, 7) u;

update groups grp set user_ids = a.users from (
  select group_id, array_agg(id order by id) as users from users group by group_id
) a where a.group_id = grp.id;

insert into accounts (id, group_id, name, type, liquidity, user_ids, balance)
select md5('account:' || g || ':' || a)::uuid, md5('group:' || g)::uuid,
  'Fixture account ' || a, case when a between 8 and 15 then 'savings' else 'payroll' end,
  case when a between 8 and 15 then 'reserve' else 'spendable' end,
  case when a = 16 then array[md5('user:' || g || ':0')::uuid, md5('user:' || g || ':1')::uuid]
    else array[md5('user:' || g || ':' || (a % 8))::uuid] end, 0
from generate_series(0, 15) g cross join generate_series(0, 16) a;

insert into categories (id, group_id, key, label, icon, color)
select md5('category:' || g || ':' || c)::uuid, md5('group:' || g)::uuid,
  'fixture_' || g || '_' || c, 'Fixture category ' || c, 'Circle', '#000000'
from generate_series(0, 15) g cross join generate_series(0, 11) c;

insert into budget_periods (id, user_id, start_date, end_date, is_active)
select md5('period:' || usr.id || ':' || months_back)::uuid, usr.id,
  (date '2026-11-01' - months_back * interval '1 month')::date,
  case when months_back > 0 then
    (date '2026-11-01' - (months_back - 1) * interval '1 month' - interval '1 day')::date end,
  months_back = 0
from users usr cross join generate_series(0, 23) months_back;
