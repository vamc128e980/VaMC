-- Serialize settlement and order-item mutations on the table_sessions row.
-- Re-runnable by design. The application calls these functions using the service role.

do $$
declare
  missing text[] := array[]::text[];
begin
  if to_regclass('public.table_sessions') is null then missing := array_append(missing, 'public.table_sessions'); end if;
  if to_regclass('public.order_items') is null then missing := array_append(missing, 'public.order_items'); end if;
  if to_regclass('public.order_batches') is null then missing := array_append(missing, 'public.order_batches'); end if;
  if to_regclass('public.restaurant_tables') is null then missing := array_append(missing, 'public.restaurant_tables'); end if;
  if cardinality(missing) > 0 then
    raise exception 'Required base tables missing: %', array_to_string(missing, ', ');
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='id')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='table_number')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='status')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='payment_status')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='payment_mode')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='subtotal')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='final_payable')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='total_amount')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='customer_phone')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='customer_name')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='settled_at')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='closed_at')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_items' and column_name='id')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_items' and column_name='session_id')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_items' and column_name='batch_id')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_items' and column_name='quantity')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_items' and column_name='unit_price')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_items' and column_name='selected_addons')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_items' and column_name='is_complimentary')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_items' and column_name='item_status')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_batches' and column_name='id')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_batches' and column_name='session_id')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_batches' and column_name='status')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_batches' and column_name='pin_verified')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_batches' and column_name='verified_at')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='restaurant_tables' and column_name='table_number')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='restaurant_tables' and column_name='status')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='restaurant_tables' and column_name='waiter_called') then
    raise exception 'Required settlement columns are missing; inspect the live schema before applying this migration.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='table_sessions' and column_name='id' and data_type='uuid')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_items' and column_name='session_id' and data_type='uuid')
    or not exists (select 1 from information_schema.columns where table_schema='public' and table_name='order_batches' and column_name='session_id' and data_type='uuid') then
    raise exception 'Session identifier columns must be UUIDs for the transactional RPC signatures.';
  end if;
end $$;

create or replace function public._vamc_session_total(p_session_id uuid, p_fallback numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count bigint;
  v_total numeric;
begin
  select count(*), coalesce(sum(
    case when coalesce(oi.is_complimentary, false) or oi.item_status = 'cancelled' then 0
      else (coalesce(oi.unit_price, 0) + coalesce(addons.addon_total, 0)) * greatest(coalesce(oi.quantity, 1), 0)
    end
  ), 0)
  into v_count, v_total
  from public.order_items oi
  left join lateral (
    select sum(case
      when (a.value ->> 'price') ~ '^-?[0-9]+([.][0-9]+)?$' then (a.value ->> 'price')::numeric
      else 0 end) as addon_total
    from jsonb_array_elements(
      case when jsonb_typeof(to_jsonb(oi.selected_addons)) = 'array'
        then to_jsonb(oi.selected_addons) else '[]'::jsonb end
    ) a(value)
  ) addons on true
  where oi.session_id = p_session_id;

  if v_count = 0 then return coalesce(p_fallback, 0); end if;
  return round(v_total, 2);
end;
$$;

-- Also serialize item writes made by existing database routines such as
-- place_order_atomic, even if that routine is maintained outside this repo.
create or replace function public.guard_open_session_order_item_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session_id uuid;
  v_status text;
  v_payment_status text;
begin
  if tg_op = 'DELETE' then
    v_session_id := old.session_id;
  else
    if tg_op = 'UPDATE' and new.session_id is distinct from old.session_id then
      raise exception using errcode = '23514', message = 'Order items cannot be moved between guest sessions.';
    end if;
    v_session_id := new.session_id;
  end if;

  if v_session_id is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  select s.status, s.payment_status into v_status, v_payment_status
    from public.table_sessions s where s.id = v_session_id for update;
  if not found then
    raise exception using errcode = '23503', message = 'Order item session does not exist.';
  end if;
  if v_payment_status = 'paid' or v_status not in ('active', 'billing_pending') then
    raise exception using errcode = '55000', message = 'Paid or closed sessions cannot accept order item writes.';
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists trg_guard_open_session_order_item_write on public.order_items;
create trigger trg_guard_open_session_order_item_write
before insert or update or delete on public.order_items
for each row execute function public.guard_open_session_order_item_write();

create or replace function public.settle_table_session_atomic(
  p_session_id uuid,
  p_payment_mode text,
  p_customer_name text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.table_sessions%rowtype;
  v_table public.restaurant_tables%rowtype;
  v_total numeric;
  v_updated public.table_sessions%rowtype;
  v_has_active boolean;
begin
  if p_payment_mode is null or p_payment_mode not in ('cash', 'upi', 'card') then
    return jsonb_build_object('success', false, 'code', 'invalid_payment_mode');
  end if;

  select * into v_session from public.table_sessions where id = p_session_id for update;
  if not found then return jsonb_build_object('success', false, 'code', 'not_found'); end if;
  if v_session.payment_status = 'paid' and v_session.status = 'completed' then
    return jsonb_build_object('success', true, 'alreadySettled', true,
      'session', to_jsonb(v_session) - 'guest_session_token_hash' - 'guest_session_token_expires_at');
  end if;
  if v_session.payment_status = 'paid' or v_session.status not in ('active', 'billing_pending') then
    return jsonb_build_object('success', false, 'code', 'session_not_open');
  end if;

  -- Serialize status recomputation when multiple sessions share one physical table.
  select * into v_table from public.restaurant_tables where table_number = v_session.table_number for update;
  v_total := public._vamc_session_total(p_session_id, v_session.total_amount);

  update public.table_sessions
     set status = 'completed', payment_status = 'paid', payment_mode = p_payment_mode,
         subtotal = v_total, total_amount = v_total, final_payable = v_total,
         customer_phone = null,
         customer_name = coalesce(nullif(btrim(p_customer_name), ''), v_session.customer_name),
         settled_at = clock_timestamp(), closed_at = clock_timestamp()
   where id = p_session_id
   returning * into v_updated;

  if found and v_table.table_number is not null then
    select exists (
      select 1 from public.table_sessions s
       where s.table_number = v_session.table_number
         and s.status = 'active' and s.payment_status is distinct from 'paid'
    ) into v_has_active;
    update public.restaurant_tables
       set status = case when v_has_active then 'occupied' else 'available' end,
           waiter_called = case when v_has_active then waiter_called else false end
     where table_number = v_session.table_number;
  end if;

  return jsonb_build_object('success', true, 'alreadySettled', false,
    'session', to_jsonb(v_updated) - 'guest_session_token_hash' - 'guest_session_token_expires_at');
end;
$$;

create or replace function public.mutate_session_order_item_atomic(
  p_session_id uuid,
  p_order_item_id text,
  p_action text,
  p_quantity integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.table_sessions%rowtype;
  v_item_id text;
  v_total numeric;
  v_item_status text;
begin
  if p_action not in ('modify_quantity', 'cancel_item', 'mark_item_served')
     or (p_action = 'modify_quantity' and (p_quantity is null or p_quantity < 1 or p_quantity > 100)) then
    return jsonb_build_object('success', false, 'code', 'invalid_mutation');
  end if;

  select * into v_session from public.table_sessions where id = p_session_id for update;
  if not found then return jsonb_build_object('success', false, 'code', 'not_found'); end if;
  if v_session.payment_status = 'paid' or v_session.status not in ('active', 'billing_pending') then
    return jsonb_build_object('success', false, 'code', 'session_not_open');
  end if;

  select oi.item_status into v_item_status from public.order_items oi
   where oi.session_id = p_session_id and oi.id::text = p_order_item_id for update;
  if not found then return jsonb_build_object('success', false, 'code', 'item_not_found'); end if;
  if v_item_status = 'cancelled' or (v_item_status = 'served' and p_action <> 'mark_item_served') then
    return jsonb_build_object('success', false, 'code', 'item_not_editable');
  end if;
  if v_item_status = 'served' and p_action = 'mark_item_served' then
    v_total := public._vamc_session_total(p_session_id, v_session.total_amount);
    return jsonb_build_object('success', true, 'total', v_total, 'item_id', p_order_item_id, 'alreadyServed', true);
  end if;

  if p_action = 'modify_quantity' then
    update public.order_items set quantity = p_quantity
     where session_id = p_session_id and id::text = p_order_item_id and item_status is distinct from 'served' and item_status is distinct from 'cancelled' returning id::text into v_item_id;
  elsif p_action = 'cancel_item' then
    update public.order_items set item_status = 'cancelled'
     where session_id = p_session_id and id::text = p_order_item_id and item_status is distinct from 'served' and item_status is distinct from 'cancelled' returning id::text into v_item_id;
  else
    update public.order_items set item_status = 'served'
     where session_id = p_session_id and id::text = p_order_item_id and item_status is distinct from 'cancelled' and item_status is distinct from 'served' returning id::text into v_item_id;
  end if;
  if v_item_id is null then return jsonb_build_object('success', false, 'code', 'item_not_found'); end if;

  v_total := public._vamc_session_total(p_session_id, v_session.total_amount);
  update public.table_sessions set subtotal = v_total, total_amount = v_total, final_payable = v_total
   where id = p_session_id;
  return jsonb_build_object('success', true, 'total', v_total, 'item_id', v_item_id);
end;
$$;

create or replace function public.confirm_session_batch_atomic(p_session_id uuid, p_batch_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.table_sessions%rowtype;
  v_batch_id text;
  v_total numeric;
  v_now timestamptz := clock_timestamp();
begin
  select * into v_session from public.table_sessions where id = p_session_id for update;
  if not found then return jsonb_build_object('success', false, 'code', 'not_found'); end if;
  if v_session.payment_status = 'paid' or v_session.status not in ('active', 'billing_pending') then
    return jsonb_build_object('success', false, 'code', 'session_not_open');
  end if;
  update public.order_batches set status = 'sent_to_kitchen', pin_verified = true, verified_at = v_now
   where session_id = p_session_id and id::text = p_batch_id and status = 'pending_waiter'
   returning id::text into v_batch_id;
  if v_batch_id is null then return jsonb_build_object('success', false, 'code', 'batch_not_pending'); end if;
  update public.order_items set item_status = 'preparing'
   where session_id = p_session_id and batch_id::text = p_batch_id
     and item_status is distinct from 'cancelled';
  v_total := public._vamc_session_total(p_session_id, v_session.total_amount);
  update public.table_sessions set subtotal = v_total, total_amount = v_total, final_payable = v_total
   where id = p_session_id;
  return jsonb_build_object('success', true, 'total', v_total, 'verifiedAt', v_now, 'batch_id', v_batch_id);
end;
$$;

revoke all on function public._vamc_session_total(uuid, numeric) from public, anon, authenticated;
revoke all on function public.guard_open_session_order_item_write() from public, anon, authenticated;
revoke all on function public.settle_table_session_atomic(uuid, text, text) from public, anon, authenticated;
revoke all on function public.mutate_session_order_item_atomic(uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.confirm_session_batch_atomic(uuid, text) from public, anon, authenticated;
grant execute on function public.settle_table_session_atomic(uuid, text, text) to service_role;
grant execute on function public.mutate_session_order_item_atomic(uuid, text, text, integer) to service_role;
grant execute on function public.confirm_session_batch_atomic(uuid, text) to service_role;

notify pgrst, 'reload schema';
