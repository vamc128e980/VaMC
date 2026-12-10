-- Option A: Enable parallel / detached open dining sessions per table_number
-- and allow 'billing_pending' ("Awaiting Counter Payment") lifecycle status.

do $$
declare
  idx record;
  con record;
begin
  -- Drop any partial/full unique constraint on table_sessions.table_number
  -- that restricts a table to only one active row at a time.
  for con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'table_sessions'
      and c.contype = 'u'
      and pg_get_constraintdef(c.oid) ilike '%table_number%'
  loop
    execute format('alter table public.table_sessions drop constraint if exists %I', con.conname);
  end loop;

  for idx in
    select i.indexname
    from pg_indexes i
    where i.schemaname = 'public'
      and i.tablename = 'table_sessions'
      and i.indexdef ilike 'CREATE UNIQUE INDEX%'
      and i.indexdef ilike '%table_number%'
      and i.indexdef not ilike '%(id%'
  loop
    execute format('drop index if exists public.%I', idx.indexname);
  end loop;

  -- Relax/update status check constraint to support billing_pending
  for con in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'table_sessions'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
      and pg_get_constraintdef(c.oid) not ilike '%payment_status%'
  loop
    execute format('alter table public.table_sessions drop constraint if exists %I', con.conname);
  end loop;
end $$;

alter table public.table_sessions
  add column if not exists billing_requested_at timestamptz,
  add column if not exists detached_reason text;

do $$
begin
  alter table public.table_sessions
    add constraint table_sessions_status_check
    check (status in ('active', 'billing_pending', 'completed', 'closed'));
exception
  when duplicate_object then null;
end $$;

create index if not exists idx_table_sessions_open_lookup
  on public.table_sessions (table_number, status, created_at desc);
