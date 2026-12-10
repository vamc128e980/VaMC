-- Shared real-time key-value store for shop toggles, catalogs, orders, serve codes, and analytics.
-- Run once in the Supabase SQL Editor to enable full Supabase persistence across all devices.

create table if not exists public.shop_sync_state (
  key text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.shop_sync_state enable row level security;

drop policy if exists "Service role full access shop_sync_state" on public.shop_sync_state;
create policy "Service role full access shop_sync_state"
  on public.shop_sync_state
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists "Public read non-PII sync signals" on public.shop_sync_state;
create policy "Public read non-PII sync signals"
  on public.shop_sync_state
  for select
  to anon, authenticated
  using (key in ('shop_ordering_status', 'admin_waiter_sync'));

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'shop_sync_state'
  ) then
    alter publication supabase_realtime add table public.shop_sync_state;
  end if;
exception
  when undefined_object then
    null;
end $$;
