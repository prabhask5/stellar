-- 0015: API tokens, for a Shortcut, a script or another program of the owner's. A token is shown
-- once, when it is made; only its SHA-256 is kept. Idempotent like every migration.

create table if not exists public.sp_api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  token_hash text not null,
  -- The first characters, to tell tokens apart.
  hint text not null,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sp_api_tokens_hash_uniq unique (token_hash),
  constraint sp_api_tokens_name_chk check (char_length(btrim(name)) between 1 and 120)
);
create index if not exists sp_api_tokens_user_idx on public.sp_api_tokens (user_id, created_at desc);
drop trigger if exists sp_api_tokens_updated on public.sp_api_tokens;
create trigger sp_api_tokens_updated before update on public.sp_api_tokens
  for each row execute function public.sp_set_updated_at();

-- Only the server reads and writes them: a session, or a token itself, must not be able to make
-- one or to see a hash by asking the database directly.
alter table public.sp_api_tokens enable row level security;
drop policy if exists sp_api_tokens_owner on public.sp_api_tokens;
create policy sp_api_tokens_owner on public.sp_api_tokens
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.sp_api_tokens from anon, authenticated;
grant all on public.sp_api_tokens to service_role;

-- The sign-in log knows of them, too.
alter table public.sp_auth_events drop constraint if exists sp_auth_events_kind_chk;
alter table public.sp_auth_events add constraint sp_auth_events_kind_chk check (kind in (
  'pin_success', 'pin_failure', 'pin_locked', 'pin_changed', 'pin_reset',
  'signed_out', 'signed_out_everywhere', 'device_revoked', 'token_created', 'token_revoked'));
