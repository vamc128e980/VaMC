-- Store only a hash of the unguessable token that owns a customer table session.
alter table if exists public.table_sessions
  add column if not exists guest_session_token_hash text,
  add column if not exists guest_session_token_expires_at timestamptz;

create unique index if not exists idx_table_sessions_guest_session_token_hash
  on public.table_sessions (guest_session_token_hash)
  where guest_session_token_hash is not null;
