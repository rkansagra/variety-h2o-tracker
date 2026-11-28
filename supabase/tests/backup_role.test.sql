-- Tests for the nightly backup login (ROADMAP item M): backup_reader can read every row of every
-- public table and sequence (RLS doesn't hide anything from it), and can't write a table, run any
-- of the app's functions, or reach the auth schema.
--
-- Self-contained and always rolled back, like the other tests: synthetic profiles use legacy
-- IDs 990901+. Run it as the database owner. Success ends with one row: 'backup role tests passed'.

begin;

-- ---------- Seed ----------
insert into public.profiles (id, auth_user_id, email, role, name, legacy_id, gallons)
values
  ('00000000-0000-4000-a000-000000000901', null, 'backup.one@example.com', 'user', 'Backup One', 990901, 40),
  ('00000000-0000-4000-a000-000000000902', null, null, 'user', 'Backup Two', 990902, 0);

insert into public.gallon_transactions (user_profile_id, amount, previous_balance, new_balance, kind, note)
values ('00000000-0000-4000-a000-000000000901', 40, 0, 40, 'purchase', 'backup test');

-- ---------- Static checks (as the owner) ----------
do $$
declare
  r record;
begin
  if not exists (select 1 from pg_roles where rolname = 'backup_reader' and rolcanlogin and rolbypassrls and not rolsuper and not rolcreaterole and not rolcreatedb) then
    raise exception 'FAIL backup_reader should be a plain login with BYPASSRLS only';
  end if;

  -- Every public table: readable, and no write privilege of any kind.
  for r in select c.oid::regclass as tbl from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') loop
    if not has_table_privilege('backup_reader', r.tbl, 'SELECT') then
      raise exception 'FAIL backup_reader can''t read %', r.tbl;
    end if;
    if has_table_privilege('backup_reader', r.tbl, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') then
      raise exception 'FAIL backup_reader can write %', r.tbl;
    end if;
  end loop;

  -- Every public sequence: readable (the dump records where IDs continue), never advanced.
  for r in select c.oid::regclass as seq from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'S' loop
    if not has_sequence_privilege('backup_reader', r.seq, 'SELECT') then
      raise exception 'FAIL backup_reader can''t read sequence %', r.seq;
    end if;
    if has_sequence_privilege('backup_reader', r.seq, 'USAGE, UPDATE') then
      raise exception 'FAIL backup_reader can advance sequence %', r.seq;
    end if;
  end loop;

  -- None of the app's functions that run with elevated rights or change data.
  for r in select p.oid::regprocedure as fn from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.prosecdef or p.proname like 'admin\_%' or p.proname like 'assistant\_%') loop
    if has_function_privilege('backup_reader', r.fn, 'EXECUTE') then
      raise exception 'FAIL backup_reader can execute %', r.fn;
    end if;
  end loop;

  if has_schema_privilege('backup_reader', 'auth', 'USAGE') then
    raise exception 'FAIL backup_reader can use the auth schema';
  end if;
  if has_schema_privilege('backup_reader', 'public', 'CREATE') then
    raise exception 'FAIL backup_reader can create objects in public';
  end if;
end $$;

-- A table created later is readable too (default privileges), so it can't miss the backup.
create table public.backup_test_later (id int);
do $$
begin
  if not has_table_privilege('backup_reader', 'public.backup_test_later', 'SELECT') then
    raise exception 'FAIL a new table isn''t readable by backup_reader';
  end if;
end $$;
drop table public.backup_test_later;

-- ---------- As backup_reader ----------
set local role backup_reader;

do $$
begin
  -- Sees every row despite RLS (both seeded customers, including the one with no login).
  if (select count(*) from public.profiles where legacy_id in (990901, 990902)) <> 2 then
    raise exception 'FAIL backup_reader doesn''t see every profile';
  end if;
  if not exists (select 1 from public.gallon_transactions where note = 'backup test') then
    raise exception 'FAIL backup_reader doesn''t see the ledger';
  end if;
  if (select count(*) from public.menu_items) = 0 then
    raise exception 'FAIL backup_reader doesn''t see the menu';
  end if;
end $$;

-- Each write is refused.
do $$
begin
  begin
    update public.profiles set gallons = 999 where legacy_id = 990901;
    raise exception 'FAIL backup_reader updated a balance';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.gallon_transactions (user_profile_id, amount, previous_balance, new_balance, kind)
    values ('00000000-0000-4000-a000-000000000901', 1, 40, 41, 'purchase');
    raise exception 'FAIL backup_reader wrote a ledger entry';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.menu_items;
    raise exception 'FAIL backup_reader deleted menu items';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_adjust_gallons('00000000-0000-4000-a000-000000000901', 5, 'nope');
    raise exception 'FAIL backup_reader ran admin_adjust_gallons';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from auth.users;
    raise exception 'FAIL backup_reader read auth.users';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;

select 'backup role tests passed' as result;

rollback;
