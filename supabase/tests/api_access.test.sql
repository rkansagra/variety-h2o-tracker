-- Tests what each API role can reach, since anyone can call the database directly with the
-- public key: a logged-out visitor (anon) reaches no customer data and no admin, assistant, or
-- sign-in function; a signed-in customer reads only their own profile and ledger and can't
-- delete, truncate, or write either table by any route, not just because no RLS policy allows
-- it; and is_admin() can't be used to find the admin. From a security review (2026-11-30)
-- that tried these attacks against a local copy; all were already blocked by RLS, and these
-- keep it that way without relying on RLS alone.
--
-- Self-contained and always rolled back, like the other tests: synthetic profiles use legacy
-- IDs 991001+. Run it as the database owner. Success ends with one row: 'api access tests passed'.

begin;

-- ---------- Seed ----------
insert into auth.users (id, email, email_confirmed_at, encrypted_password)
values
  ('00000000-0000-4000-b000-000000001001', 'admin.access@example.com', now(), 'hashed'),
  ('00000000-0000-4000-b000-000000001002', 'cara.access@example.com', now(), null),
  ('00000000-0000-4000-b000-000000001003', 'bob.access@example.com', now(), null);

insert into public.profiles (id, auth_user_id, email, role, name, legacy_id, gallons)
values
  ('00000000-0000-4000-a000-000000001001', '00000000-0000-4000-b000-000000001001', 'admin.access@example.com', 'admin', 'Admin Access', 991001, 0),
  ('00000000-0000-4000-a000-000000001002', '00000000-0000-4000-b000-000000001002', 'cara.access@example.com', 'user', 'Cara Access', 991002, 0),
  ('00000000-0000-4000-a000-000000001003', '00000000-0000-4000-b000-000000001003', 'bob.access@example.com', 'user', 'Bob Access', 991003, 0);

-- One ledger entry each, written the only way the app can: as the admin, through the RPC.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-b000-000000001001","role":"authenticated"}', true);
set local role authenticated;
select public.admin_adjust_gallons('00000000-0000-4000-a000-000000001002', 10, 'seed');
select public.admin_adjust_gallons('00000000-0000-4000-a000-000000001003', 20, 'seed');
reset role;

-- Expects `call` to be refused for lack of privilege (not filtered to 0 rows by RLS).
create function pg_temp.expect_denied(call text) returns void language plpgsql as $$
begin
  execute call;
  raise exception 'FAIL % was allowed', call;
exception when insufficient_privilege then
  return;
end;
$$;

-- ---------- Static: table privileges ----------
do $$
declare
  t text;
  p text;
begin
  -- Logged-out visitors: nothing at all on customer data or the menu edit log.
  foreach t in array array['public.profiles', 'public.gallon_transactions', 'public.menu_changes'] loop
    foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege('anon', t, p) then raise exception 'FAIL anon has % on %', p, t; end if;
    end loop;
  end loop;
  -- Signed-in users: read only (RLS picks the rows). profiles' one writable column
  -- (water_type) is a column grant, checked in profile_writes.test.sql.
  foreach t in array array['public.profiles', 'public.gallon_transactions'] loop
    if not has_table_privilege('authenticated', t, 'SELECT') then raise exception 'FAIL authenticated cannot read %', t; end if;
    foreach p in array array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege('authenticated', t, p) then raise exception 'FAIL authenticated has table-wide % on %', p, t; end if;
    end loop;
  end loop;
end $$;

-- ---------- Static: functions ----------
do $$
declare
  f record;
begin
  -- No SECURITY DEFINER function (they skip RLS) is callable while logged out, including any
  -- added later. The admin, assistant, and sign-in functions are all checked by name too.
  for f in
    select p.oid::regprocedure as sig, p.prosecdef, p.proname
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
  loop
    if has_function_privilege('anon', f.sig, 'EXECUTE')
       and (f.prosecdef or f.proname ~ '^(admin_|assistant_)' or f.proname in ('link_my_profile', 'is_admin')) then
      raise exception 'FAIL anon can execute %', f.sig;
    end if;
  end loop;
end $$;

-- ---------- A logged-out visitor ----------
set local role anon;
select pg_temp.expect_denied('select * from public.profiles');
select pg_temp.expect_denied('select * from public.gallon_transactions');
select pg_temp.expect_denied('select public.link_my_profile()');
select pg_temp.expect_denied($q$select public.is_admin('00000000-0000-4000-b000-000000001001')$q$);
reset role;

-- ---------- A signed-in customer (Cara) ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-b000-000000001002","role":"authenticated"}', true);
set local role authenticated;

do $$
begin
  if (select count(*) from public.profiles) <> 1 then raise exception 'FAIL customer sees % profiles', (select count(*) from public.profiles); end if;
  if exists (select 1 from public.gallon_transactions where user_profile_id <> '00000000-0000-4000-a000-000000001002') then
    raise exception 'FAIL customer sees another customer''s ledger';
  end if;
  if (select count(*) from public.gallon_transactions) <> 1 then raise exception 'FAIL customer sees % of own ledger rows', (select count(*) from public.gallon_transactions); end if;
  -- is_admin() answers only for the caller, so it can't be used to find the admin.
  if public.is_admin('00000000-0000-4000-b000-000000001001') then raise exception 'FAIL is_admin answered for someone else'; end if;
end $$;

select pg_temp.expect_denied($q$delete from public.profiles where id = '00000000-0000-4000-a000-000000001003'$q$);
select pg_temp.expect_denied($q$delete from public.profiles where id = '00000000-0000-4000-a000-000000001002'$q$);
select pg_temp.expect_denied('truncate public.profiles cascade');
select pg_temp.expect_denied($q$insert into public.gallon_transactions (user_profile_id, amount, previous_balance, new_balance, kind, note)
  values ('00000000-0000-4000-a000-000000001002', 1000, 10, 1010, 'purchase', 'free water')$q$);
select pg_temp.expect_denied('update public.gallon_transactions set amount = 1000');
select pg_temp.expect_denied('delete from public.gallon_transactions');
select pg_temp.expect_denied('truncate public.gallon_transactions');
reset role;

-- ---------- Nothing changed ----------
do $$
begin
  if (select count(*) from public.profiles where legacy_id between 991001 and 991003) <> 3 then raise exception 'FAIL a profile is gone'; end if;
  if (select count(*) from public.gallon_transactions t join public.profiles p on p.id = t.user_profile_id where p.legacy_id between 991001 and 991003) <> 2 then
    raise exception 'FAIL the ledger changed';
  end if;
  if (select gallons from public.profiles where legacy_id = 991003) <> 20 then raise exception 'FAIL Bob''s balance changed'; end if;
end $$;

select 'api access tests passed' as result;

rollback;
