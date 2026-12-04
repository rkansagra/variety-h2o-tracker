-- Tests for my_season_stats() in schema.sql (ROADMAP item Q, the customer's shareable recap card).
--
-- Self-contained and always rolled back, like assistant_tools.test.sql: synthetic customers
-- (legacy IDs 990201+, ledger entries dated 2021 so they never overlap real data), signed in by
-- setting the JWT claims Supabase's auth.uid() reads. Raises on the first failed check; success
-- ends with one row: 'season recap tests passed'.

begin;

-- ---------- Seed ----------
insert into auth.users (id, email)
values
  ('00000000-0000-4000-b000-000000000201', 'admin.recap@example.com'),
  ('00000000-0000-4000-b000-000000000211', 'rosa.recap@example.com'),
  ('00000000-0000-4000-b000-000000000212', 'sam.recap@example.com');

insert into public.profiles (id, auth_user_id, email, role, name, legacy_id, gallons, member_since)
values
  ('00000000-0000-4000-a000-000000000201', '00000000-0000-4000-b000-000000000201', 'admin.recap@example.com', 'admin', 'Admin Recap', 990201, 0, null),
  -- Rosa: the customer whose recap is checked.
  ('00000000-0000-4000-a000-000000000211', '00000000-0000-4000-b000-000000000211', 'rosa.recap@example.com', 'user', 'Rosa Recap', 990211, 0, '2019-06-15'),
  -- Sam: another customer, whose entries must never reach Rosa's numbers.
  ('00000000-0000-4000-a000-000000000212', '00000000-0000-4000-b000-000000000212', 'sam.recap@example.com', 'user', 'Sam Recap', 990212, 0, null);

-- Balances aren't checked here, so previous/new_balance only need to satisfy their constraints.
insert into public.gallon_transactions (id, user_profile_id, actor_profile_id, amount, previous_balance, new_balance, created_at, kind, corrects_transaction_id)
overriding system value
values
  -- 2021-03-06 (Saturday): Rosa buys 50 and fills 10. One visit.
  (9902001, '00000000-0000-4000-a000-000000000211', '00000000-0000-4000-a000-000000000201', 50, 0, 50, '2021-03-06 17:00+00', 'purchase', null),
  (9902002, '00000000-0000-4000-a000-000000000211', '00000000-0000-4000-a000-000000000201', -10, 50, 40, '2021-03-06 17:05+00', 'fill', null),
  -- 06:30 UTC on 03-14 is 23:30 on Saturday 03-13 in Tucson: a Saturday visit.
  (9902003, '00000000-0000-4000-a000-000000000211', '00000000-0000-4000-a000-000000000201', -5, 40, 35, '2021-03-14 06:30+00', 'fill', null),
  -- 2021-03-17 (Wednesday): a 20-gallon fill, corrected later. Neither the fill nor the
  -- correction counts, so no visit that day and no gallons.
  (9902004, '00000000-0000-4000-a000-000000000211', '00000000-0000-4000-a000-000000000201', -20, 35, 15, '2021-03-17 18:00+00', 'fill', null),
  (9902005, '00000000-0000-4000-a000-000000000211', '00000000-0000-4000-a000-000000000201', 20, 15, 35, '2021-03-17 18:10+00', 'correction', 9902004),
  -- 2021-03-22 (Monday): a 4-gallon fill.
  (9902006, '00000000-0000-4000-a000-000000000211', '00000000-0000-4000-a000-000000000201', -4, 35, 31, '2021-03-22 18:00+00', 'fill', null),
  -- 2021-04-10, outside the March range used below.
  (9902007, '00000000-0000-4000-a000-000000000211', '00000000-0000-4000-a000-000000000201', -6, 31, 25, '2021-04-10 18:00+00', 'fill', null),
  -- Sam, same month: 100 gallons on a Tuesday.
  (9902008, '00000000-0000-4000-a000-000000000212', '00000000-0000-4000-a000-000000000201', -100, 200, 100, '2021-03-09 18:00+00', 'fill', null);

-- ---------- Static checks: read-only, runs as the caller, not callable logged out ----------
do $$
declare
  f record;
begin
  select p.oid, p.provolatile, p.prosecdef into f
  from pg_proc p where p.oid = 'public.my_season_stats(date, date)'::regprocedure;
  if f.provolatile <> 's' then raise exception 'FAIL my_season_stats is not STABLE'; end if;
  if f.prosecdef then raise exception 'FAIL my_season_stats is SECURITY DEFINER'; end if;
  if has_function_privilege('anon', f.oid, 'execute') then raise exception 'FAIL anon can execute my_season_stats'; end if;
  if not has_function_privilege('authenticated', f.oid, 'execute') then raise exception 'FAIL authenticated cannot execute my_season_stats'; end if;
  if pg_get_function_result(f.oid) ~* '(email|name|legacy|balance|gallons\s+integer)' then
    raise exception 'FAIL my_season_stats returns personal or balance columns: %', pg_get_function_result(f.oid);
  end if;
end $$;

-- ---------- Rosa: her own March ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-b000-000000000211","role":"authenticated"}', true);
set local role authenticated;

do $$
declare
  r record;
  n integer;
begin
  select count(*) into n from public.my_season_stats('2021-03-01', '2021-03-31');
  if n <> 1 then raise exception 'FAIL expected exactly one row, got %', n; end if;
  select * into r from public.my_season_stats('2021-03-01', '2021-03-31');
  -- 10 + 5 + 4: the corrected 20 is out, April is out, Sam's 100 is invisible.
  if r.gallons_filled <> 19 then raise exception 'FAIL gallons_filled %', r.gallons_filled; end if;
  -- 03-06, 03-13 (late evening, store time), 03-22. Not 03-17 (corrected), not 03-14 (UTC day).
  if r.visits <> 3 then raise exception 'FAIL visits %', r.visits; end if;
  -- floor(19 * 128 / 16.9) = floor(143.9...) = 143.
  if r.bottles_avoided <> 143 then raise exception 'FAIL bottles_avoided %', r.bottles_avoided; end if;
  if r.favorite_weekday <> 'Saturday' then raise exception 'FAIL favorite_weekday %', r.favorite_weekday; end if;
  if r.first_visit <> '2021-03-06' or r.last_visit <> '2021-03-22' then
    raise exception 'FAIL first/last visit % / %', r.first_visit, r.last_visit;
  end if;
  if r.customer_since <> '2019-06-15' then raise exception 'FAIL customer_since %', r.customer_since; end if;

  -- The day boundary is Tucson midnight: a range of just 03-13 includes the 06:30 UTC 03-14 fill,
  -- and a range of just 03-14 doesn't.
  select * into r from public.my_season_stats('2021-03-13', '2021-03-13');
  if r.visits <> 1 or r.gallons_filled <> 5 then raise exception 'FAIL 03-13 only: %', r; end if;
  select * into r from public.my_season_stats('2021-03-14', '2021-03-14');
  if r.visits <> 0 or r.gallons_filled <> 0 then raise exception 'FAIL 03-14 only: %', r; end if;

  -- A purchase is a visit but adds no gallons filled.
  select * into r from public.my_season_stats('2021-03-06', '2021-03-06');
  if r.visits <> 1 or r.gallons_filled <> 10 then raise exception 'FAIL 03-06 only: %', r; end if;

  -- A tie between weekdays goes to the earlier day of the week: Monday (03-22) and Saturday
  -- (03-13) have one visit each here.
  select * into r from public.my_season_stats('2021-03-13', '2021-03-22');
  if r.favorite_weekday <> 'Monday' then raise exception 'FAIL tie-break %', r.favorite_weekday; end if;

  -- An empty range: one row, zeros, no visit dates; customer_since is still known.
  select * into r from public.my_season_stats('2020-01-01', '2020-12-31');
  if r.gallons_filled <> 0 or r.visits <> 0 or r.bottles_avoided <> 0 or r.favorite_weekday is not null
     or r.first_visit is not null or r.last_visit is not null then
    raise exception 'FAIL empty range: %', r;
  end if;
  if r.customer_since <> '2019-06-15' then raise exception 'FAIL empty range customer_since %', r.customer_since; end if;

  begin
    perform * from public.my_season_stats('2021-03-31', '2021-03-01');
    raise exception 'FAIL reversed range was allowed';
  exception when raise_exception then
    if sqlerrm not like 'start must be%' then raise; end if;
  end;
  begin
    perform * from public.my_season_stats('2020-01-01', '2021-01-02');
    raise exception 'FAIL 367-day range was allowed';
  exception when raise_exception then
    if sqlerrm not like 'range must be%' then raise; end if;
  end;
end $$;

-- ---------- Sam sees only his own ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-b000-000000000212","role":"authenticated"}', true);
do $$
declare
  r record;
begin
  select * into r from public.my_season_stats('2021-03-01', '2021-03-31');
  if r.gallons_filled <> 100 or r.visits <> 1 or r.favorite_weekday <> 'Tuesday' then
    raise exception 'FAIL Sam: %', r;
  end if;
end $$;

-- ---------- The admin, and a login with no record, get zeros, not the shop's totals ----------
-- RLS lets the admin read every row; the function must still count only the caller's own.
do $$
declare
  who text;
  r record;
begin
  foreach who in array array['00000000-0000-4000-b000-000000000201', '00000000-0000-4000-b000-0000000002ff'] loop
    perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', who), true);
    select * into r from public.my_season_stats('2021-03-01', '2021-03-31');
    if r.gallons_filled <> 0 or r.visits <> 0 or r.customer_since is not null then
      raise exception 'FAIL % got someone else''s numbers: %', who, r;
    end if;
  end loop;
end $$;

reset role;

-- ---------- Logged out is refused ----------
set local role anon;
do $$
begin
  perform * from public.my_season_stats('2021-03-01', '2021-03-31');
  raise exception 'FAIL anon was allowed';
exception when insufficient_privilege then
  null;
end $$;
reset role;

select 'season recap tests passed' as result;

rollback;
