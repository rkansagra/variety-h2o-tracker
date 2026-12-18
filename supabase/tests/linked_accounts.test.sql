-- Tests for linked accounts: one customer with several customer numbers (one per water type).
-- Staff link them with admin_link_customer() and unlink with admin_unlink_customer() (admin-only);
-- the main account's login can then read every linked account and its ledger, and nobody else's;
-- links stay one level deep; the recap counts all of the customer's accounts; and an account with
-- linked accounts can't be anonymized until they're dealt with.
--
-- Self-contained and always rolled back, like the other tests: synthetic profiles use legacy
-- IDs 990701+. Run it as the database owner. Success ends with one row: 'linked accounts tests passed'.

begin;

-- ---------- Seed ----------
insert into auth.users (id, email, email_confirmed_at)
values
  ('00000000-0000-4000-b000-000000000701', 'admin.linked@example.com', now()),
  ('00000000-0000-4000-b000-000000000702', 'mark.linked@example.com', now()),
  ('00000000-0000-4000-b000-000000000705', 'other.linked@example.com', now());

insert into public.profiles (id, auth_user_id, email, role, name, legacy_id, gallons, water_type, member_since)
values
  ('00000000-0000-4000-a000-000000000701', '00000000-0000-4000-b000-000000000701', 'admin.linked@example.com', 'admin', 'Admin Linked', 990701, 0, null, null),
  -- Mark: main account (with the login) and two more numbers, one per water type.
  ('00000000-0000-4000-a000-000000000702', '00000000-0000-4000-b000-000000000702', 'mark.linked@example.com', 'user', 'Mark Linked', 990702, 10, 'alkaline', '2024-05-01'),
  ('00000000-0000-4000-a000-000000000703', null, null, 'user', 'Mark Linked', 990703, 20, 'remineralized', '2023-02-01'),
  ('00000000-0000-4000-a000-000000000704', null, null, 'user', 'Mark Linked', 990704, 30, 'purified', null),
  -- Someone else, with their own login.
  ('00000000-0000-4000-a000-000000000705', '00000000-0000-4000-b000-000000000705', 'other.linked@example.com', 'user', 'Other Linked', 990705, 40, null, null),
  -- An account with an email but no login yet, and a deleted one.
  ('00000000-0000-4000-a000-000000000706', null, 'emailed.linked@example.com', 'user', 'Emailed Linked', 990706, 0, null, null),
  ('00000000-0000-4000-a000-000000000707', null, null, 'user', 'Deleted customer', 990707, 0, null, null);
update public.profiles set anonymized_at = now() where legacy_id = 990707;

-- A fill on each of Mark's accounts and on the other customer's, inside the recap range.
insert into public.gallon_transactions (user_profile_id, amount, previous_balance, new_balance, kind, created_at)
values
  ('00000000-0000-4000-a000-000000000702', -5, 15, 10, 'fill', '2026-11-02 18:00+00'),
  ('00000000-0000-4000-a000-000000000703', -5, 25, 20, 'fill', '2026-11-03 18:00+00'),
  ('00000000-0000-4000-a000-000000000704', -5, 35, 30, 'fill', '2026-11-03 19:00+00'),
  ('00000000-0000-4000-a000-000000000705', -5, 45, 40, 'fill', '2026-11-04 18:00+00');

create function pg_temp.as_login(login_suffix text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    format('{"sub":"00000000-0000-4000-b000-000000000%s","role":"authenticated"}', login_suffix), true);
end;
$$;

-- Expects `call` to raise exactly `message`.
create function pg_temp.expect_error(call text, message text) returns void language plpgsql as $$
begin
  execute call;
  raise exception 'FAIL no error from %', call;
exception when raise_exception then
  if sqlerrm = message then return; end if;
  if sqlerrm like 'FAIL%' then raise; end if;
  raise exception 'FAIL % raised "%" instead of "%"', call, sqlerrm, message;
end;
$$;

-- ---------- Customers can't link or unlink ----------
select pg_temp.as_login('702');
set local role authenticated;
do $$
begin
  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000702', 990705)$q$,
    'Only admins can link accounts');
  perform pg_temp.expect_error(
    $q$select public.admin_unlink_customer(990703)$q$,
    'Only admins can unlink accounts');
  -- Not linked yet: Mark sees only his main account.
  if (select count(*) from public.profiles) <> 1 then raise exception 'FAIL Mark sees % profiles before linking', (select count(*) from public.profiles); end if;
end $$;
reset role;

-- ---------- As the admin: linking ----------
select pg_temp.as_login('701');
set local role authenticated;
do $$
declare
  r public.profiles;
begin
  r := public.admin_link_customer('00000000-0000-4000-a000-000000000702', 990703);
  if r.primary_profile_id <> '00000000-0000-4000-a000-000000000702' then raise exception 'FAIL 990703 not linked'; end if;
  perform public.admin_link_customer('00000000-0000-4000-a000-000000000702', 990704);

  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000702', 990703)$q$,
    '#990703 is already linked to this account');
  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000702', 990702)$q$,
    'That''s this same account');
  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000702', 990705)$q$,
    '#990705 has its own login, so it can''t be linked');
  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000702', 990706)$q$,
    '#990706 has its own email (emailed.linked@example.com); only an account with no email can be linked');
  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000702', 990707)$q$,
    'Customer #990707''s data was deleted');
  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000702', 990701)$q$,
    'No customer #990701');
  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000702', 999999)$q$,
    'No customer #999999');
  -- No chains, either way round.
  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000703', 990706)$q$,
    'This account is itself linked to #990702; link accounts from there');
  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000705', 990703)$q$,
    '#990703 is already linked to #990702; unlink it there first');
  perform pg_temp.expect_error(
    $q$select public.admin_link_customer('00000000-0000-4000-a000-000000000706', 990702)$q$,
    'Other accounts are linked to #990702; link this one to #990702 instead');
  -- A linked account's email is its main account's.
  perform pg_temp.expect_error(
    $q$select public.admin_set_customer_email('00000000-0000-4000-a000-000000000703', 'mark2@example.com')$q$,
    'This account is linked to #990702, which holds the sign-in email');
  -- Search and lookup show the links both ways; a linked account isn't "no login yet".
  if (select linked_accounts from public.admin_get_customer(990702)) <> array[990703, 990704] then
    raise exception 'FAIL main account lists %', (select linked_accounts from public.admin_get_customer(990702));
  end if;
  if (select linked_to from public.admin_get_customer(990704)) <> 990702 then raise exception 'FAIL 990704 linked_to wrong'; end if;
  if exists (select 1 from public.admin_search_customers('Mark Linked', 'nologin')) then
    raise exception 'FAIL linked accounts listed as no login';
  end if;
  if (select count(*) from public.admin_search_customers('Mark Linked')) <> 3 then raise exception 'FAIL search lost an account'; end if;
  -- Deleting the main account's data waits for the linked ones.
  perform pg_temp.expect_error(
    $q$select public.admin_anonymize_customer('00000000-0000-4000-a000-000000000702')$q$,
    'Accounts #990703, #990704 are linked to this one. Delete or unlink those first.');
end $$;
reset role;

-- Direct writes (the SQL editor) can't make a chain or give a linked account an email either.
do $$
begin
  begin
    update public.profiles set primary_profile_id = '00000000-0000-4000-a000-000000000703' where legacy_id = 990706;
    raise exception 'FAIL linked to a linked account';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    update public.profiles set email = 'mark3@example.com' where legacy_id = 990703;
    raise exception 'FAIL linked account got an email';
  exception when check_violation then
    null;
  end;
end $$;

-- ---------- Mark's login reads all three accounts, and only those ----------
select pg_temp.as_login('702');
set local role authenticated;
do $$
declare
  stats record;
begin
  if (select array_agg(legacy_id order by legacy_id) from public.profiles) <> array[990702, 990703, 990704] then
    raise exception 'FAIL Mark sees %', (select array_agg(legacy_id order by legacy_id) from public.profiles);
  end if;
  if (select count(*) from public.gallon_transactions) <> 3 then
    raise exception 'FAIL Mark sees % ledger entries', (select count(*) from public.gallon_transactions);
  end if;
  -- The recap covers all of the customer's accounts: 15 gallons over 2 days, customer since the
  -- earliest account.
  select * into stats from public.my_season_stats('2026-10-01', '2026-12-31');
  if stats.gallons_filled <> 15 or stats.visits <> 2 or stats.customer_since <> '2023-02-01' then
    raise exception 'FAIL Mark''s recap %', stats;
  end if;
end $$;
reset role;

select pg_temp.as_login('705');
set local role authenticated;
do $$
begin
  if (select array_agg(legacy_id) from public.profiles) <> array[990705] then raise exception 'FAIL other customer sees Mark'; end if;
  if (select count(*) from public.gallon_transactions) <> 1 then raise exception 'FAIL other customer sees Mark''s ledger'; end if;
end $$;
reset role;

-- ---------- Unlinking ----------
select pg_temp.as_login('701');
set local role authenticated;
do $$
declare
  r public.profiles;
begin
  r := public.admin_unlink_customer(990704);
  if r.primary_profile_id is not null or r.gallons <> 30 then raise exception 'FAIL unlink changed %', r; end if;
  perform pg_temp.expect_error(
    $q$select public.admin_unlink_customer(990704)$q$,
    'This account isn''t linked');
  perform pg_temp.expect_error(
    $q$select public.admin_unlink_customer(990702)$q$,
    'This account isn''t linked');
  -- Deleting a linked account's data unlinks it.
  r := public.admin_anonymize_customer('00000000-0000-4000-a000-000000000703');
  if r.primary_profile_id is not null then raise exception 'FAIL anonymized account still linked'; end if;
end $$;
reset role;

select pg_temp.as_login('702');
set local role authenticated;
do $$
begin
  if (select array_agg(legacy_id) from public.profiles) <> array[990702] then
    raise exception 'FAIL Mark still sees %', (select array_agg(legacy_id) from public.profiles);
  end if;
end $$;
reset role;

select 'linked accounts tests passed' as result;

rollback;
