-- Allows safe real-time postgres_changes delivery for non-PII Waiter/Admin sync and shop ordering status keys.
drop policy if exists "Public read non-PII sync signals" on public.shop_sync_state;
create policy "Public read non-PII sync signals"
  on public.shop_sync_state
  for select
  to anon, authenticated
  using (key in ('shop_ordering_status', 'admin_waiter_sync'));
