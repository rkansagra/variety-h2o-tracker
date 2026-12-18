-- Tests for customer names: staff rename a record (admin_set_customer_name); a customer asks for a
-- fix (request_my_name_change) that changes nothing until staff approve it
-- (admin_review_name_request), which renames the main account and any accounts linked to it;
-- customers can't approve, list, or rename; and names are trimmed and length-checked.
--
-- Self-contained and always rolled back, like the other tests: synthetic profiles use legacy
-- IDs 990801+. Run it as the database owner. Success ends with one row: 'name requests tests passed'.

begin;

-- ---------- Seed ----------
insert into auth.users (id, email, email_confirmed_at)
values
  ('00000000-0000-4000-b000-000000000801', 'admin.names@example.com', now()),
  ('00000000-0000-4000-b000-000000000802', 'jo.names@example.com', now()),
  ('00000000-0000-4000-b000-000000000805', 'nobody.names@example.com', now());

insert into public.profiles (id, auth_user_id, email, role, name, legacy_id)
values
  ('00000000-0000-4000-a000-000000000801', '00000000-0000-4000-b000-000000000801', 'admin.names@example.com', 'admin', 'Admin Names', 990801),
  -- Jo: main account with a login, a linked account, and a typo in the imported name.
  ('00000000-0000-4000-a000-000000000802', '00000000-0000-4000-b000-000000000802', 'jo.names@example.com', 'user', 'Jo Nmaes', 990802),
  ('00000000-0000-4000-a000-000000000803', null, null, 'user', 'Jo Nmaes', 990803),
  ('00000000-0000-4000-a000-000000000804', null, null, 'user', 'Pat Names', 990804);
update public.profiles set primary_profile_id = '00000000-0000-4000-a000-000000000802' where legacy_id = 990803;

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

-- ---------- As the customer ----------
select pg_temp.as_login('802');
set local role authenticated;
do $$
declare
  r public.profiles;
begin
  perform pg_temp.expect_error($q$select public.request_my_name_change('J')$q$, 'Enter a name');
  perform pg_temp.expect_error($q$select public.request_my_name_change(repeat('a', 81))$q$, 'Keep the name to 80 characters');
  perform pg_temp.expect_error($q$select public.request_my_name_change(' Jo   Nmaes ')$q$, 'That''s already your name');

  r := public.request_my_name_change('  Jo    Names ');
  if r.requested_name <> 'Jo Names' or r.name <> 'Jo Nmaes' or r.name_requested_at is null then
    raise exception 'FAIL request saved as %', r;
  end if;
  -- The customer sees their own pending request, and the name itself hasn't changed.
  if (select requested_name from public.profiles where legacy_id = 990802) <> 'Jo Names' then raise exception 'FAIL customer can''t read their request'; end if;

  -- Customers can't approve, list, rename, or write the columns directly.
  perform pg_temp.expect_error(
    $q$select public.admin_review_name_request('00000000-0000-4000-a000-000000000802', true)$q$,
    'Only admins can review name requests');
  perform pg_temp.expect_error($q$select * from public.admin_name_requests()$q$, 'Only admins can review name requests');
  perform pg_temp.expect_error(
    $q$select public.admin_set_customer_name('00000000-0000-4000-a000-000000000802', 'Jo Names')$q$,
    'Only admins can rename customers');
  begin
    update public.profiles set name = 'Jo Names' where legacy_id = 990802;
    raise exception 'FAIL customer wrote their name';
  exception when insufficient_privilege then
    null;
  end;
  begin
    update public.profiles set requested_name = 'Whatever' where legacy_id = 990802;
    raise exception 'FAIL customer wrote requested_name';
  exception when insufficient_privilege then
    null;
  end;
end $$;
reset role;

-- A login with no customer record can't ask.
select pg_temp.as_login('805');
set local role authenticated;
do $$
begin
  perform pg_temp.expect_error($q$select public.request_my_name_change('Someone')$q$, 'No customer record for this login');
end $$;
reset role;

-- ---------- As the admin ----------
select pg_temp.as_login('801');
set local role authenticated;
do $$
declare
  r public.profiles;
begin
  if (select array_agg(legacy_id) from public.admin_name_requests()) <> array[990802] then
    raise exception 'FAIL pending list %', (select array_agg(legacy_id) from public.admin_name_requests());
  end if;
  if (select requested_name from public.admin_get_customer(990802)) <> 'Jo Names' then raise exception 'FAIL lookup lacks the request'; end if;

  -- Approving renames the main account and its linked account, and clears the request.
  r := public.admin_review_name_request('00000000-0000-4000-a000-000000000802', true);
  if r.name <> 'Jo Names' or r.requested_name is not null then raise exception 'FAIL approve gave %', r; end if;
  if (select name from public.profiles where legacy_id = 990803) <> 'Jo Names' then raise exception 'FAIL linked account not renamed'; end if;
  if (select name from public.profiles where legacy_id = 990804) <> 'Pat Names' then raise exception 'FAIL someone else renamed'; end if;
  if exists (select 1 from public.admin_name_requests()) then raise exception 'FAIL request still pending'; end if;
  perform pg_temp.expect_error(
    $q$select public.admin_review_name_request('00000000-0000-4000-a000-000000000802', true)$q$,
    'No name request to review');

  -- Staff rename directly; that also clears a pending request.
  r := public.admin_set_customer_name('00000000-0000-4000-a000-000000000804', '  Pat   Namez ');
  if r.name <> 'Pat Namez' then raise exception 'FAIL rename gave %', r.name; end if;
  perform pg_temp.expect_error(
    $q$select public.admin_set_customer_name('00000000-0000-4000-a000-000000000804', ' ')$q$, 'Enter a name');
  perform pg_temp.expect_error(
    $q$select public.admin_set_customer_name('00000000-0000-4000-a000-000000000801', 'Boss')$q$, 'Customer profile not found');
end $$;
reset role;

-- Rejecting leaves the name as it was.
select pg_temp.as_login('802');
set local role authenticated;
select public.request_my_name_change('Joseph Names');
reset role;
select pg_temp.as_login('801');
set local role authenticated;
do $$
declare
  r public.profiles;
begin
  r := public.admin_review_name_request('00000000-0000-4000-a000-000000000802', false);
  if r.name <> 'Jo Names' or r.requested_name is not null then raise exception 'FAIL reject gave %', r; end if;
end $$;
reset role;

-- A blank request cancels; anonymizing clears a pending one.
select pg_temp.as_login('802');
set local role authenticated;
do $$
declare
  r public.profiles;
begin
  perform public.request_my_name_change('Jo Q. Names');
  r := public.request_my_name_change('  ');
  if r.requested_name is not null or r.name_requested_at is not null then raise exception 'FAIL cancel left %', r; end if;
  perform public.request_my_name_change('Jo Q. Names');
end $$;
reset role;
select pg_temp.as_login('801');
set local role authenticated;
select public.admin_unlink_customer(990803);
select public.admin_anonymize_customer('00000000-0000-4000-a000-000000000802');
do $$
begin
  if exists (select 1 from public.admin_name_requests()) then raise exception 'FAIL anonymized request still listed'; end if;
end $$;
reset role;

select 'name requests tests passed' as result;

rollback;
