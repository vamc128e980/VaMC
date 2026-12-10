-- Ensures optional columns used by Mastermind/Megamind auth & 2FA exist on public.staff_accounts.

alter table if exists public.staff_accounts
  add column if not exists email text,
  add column if not exists phone text,
  add column if not exists totp_secret text,
  add column if not exists mfa_secret text;
