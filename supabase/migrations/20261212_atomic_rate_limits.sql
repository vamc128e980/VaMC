-- Shared, atomic rate limit buckets for horizontally scaled Next.js instances.
create table if not exists public.rate_limit_buckets (
  rate_key text primary key,
  window_start timestamptz not null,
  attempt_count integer not null check (attempt_count >= 0),
  updated_at timestamptz not null default now()
);

alter table public.rate_limit_buckets enable row level security;
revoke all on public.rate_limit_buckets from anon, authenticated;
grant all on public.rate_limit_buckets to service_role;

create or replace function public.check_rate_limit_atomic(
  p_rate_key text,
  p_max_attempts integer,
  p_window_seconds integer
)
returns table(allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_start timestamptz;
  v_count integer;
  v_elapsed integer;
begin
  if p_rate_key is null or length(p_rate_key) < 1 or length(p_rate_key) > 512
     or p_max_attempts < 1 or p_window_seconds < 1 then
    raise exception 'Invalid rate limit arguments';
  end if;

  insert into public.rate_limit_buckets(rate_key, window_start, attempt_count, updated_at)
  values (p_rate_key, v_now, 1, v_now)
  on conflict (rate_key) do nothing;

  select b.window_start, b.attempt_count
    into v_start, v_count
    from public.rate_limit_buckets b
   where b.rate_key = p_rate_key
   for update;

  v_elapsed := greatest(0, floor(extract(epoch from (v_now - v_start)))::integer);
  if v_elapsed >= p_window_seconds then
    update public.rate_limit_buckets
       set window_start = v_now, attempt_count = 1, updated_at = v_now
     where rate_key = p_rate_key;
    return query select true, 0;
    return;
  end if;

  update public.rate_limit_buckets
     set attempt_count = v_count + 1, updated_at = v_now
   where rate_key = p_rate_key
   returning attempt_count into v_count;

  return query select v_count <= p_max_attempts,
    case when v_count > p_max_attempts then greatest(1, p_window_seconds - v_elapsed) else 0 end;
end;
$$;

revoke all on function public.check_rate_limit_atomic(text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_rate_limit_atomic(text, integer, integer) to service_role;

create or replace function public.record_staff_login_failure(
  p_staff_id bigint,
  p_max_attempts integer,
  p_lockout_seconds integer
)
returns table(locked_until timestamptz, retry_after_seconds integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_next integer;
  v_locked_until timestamptz;
begin
  if p_staff_id is null or p_staff_id < 1 or p_max_attempts < 1 or p_lockout_seconds < 1 then
    raise exception 'Invalid login failure arguments';
  end if;

  update public.staff_accounts s
     set failed_attempts = case when coalesce(s.failed_attempts, 0) + 1 >= p_max_attempts then 0
                                else coalesce(s.failed_attempts, 0) + 1 end,
         locked_until = case when coalesce(s.failed_attempts, 0) + 1 >= p_max_attempts
                             then v_now + make_interval(secs => p_lockout_seconds)
                             else null end,
         updated_at = v_now
   where s.id = p_staff_id and s.is_active = true
   returning s.failed_attempts, s.locked_until into v_next, v_locked_until;

  if not found then
    return;
  end if;
  return query select v_locked_until,
    case when v_locked_until is not null then p_lockout_seconds else 0 end;
end;
$$;

revoke all on function public.record_staff_login_failure(bigint, integer, integer) from public, anon, authenticated;
grant execute on function public.record_staff_login_failure(bigint, integer, integer) to service_role;
