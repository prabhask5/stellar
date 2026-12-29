-- 0018: the passcode by its name, passkeys, and a lock that asks at once. Idempotent like every
-- migration.

-- The sign-in log. What it said before keeps its words: a log is not rewritten.
alter table public.sp_auth_events drop constraint if exists sp_auth_events_kind_chk;
alter table public.sp_auth_events add constraint sp_auth_events_kind_chk check (kind in (
  'pin_success', 'pin_failure', 'pin_locked', 'pin_changed', 'pin_reset',
  'passcode_success', 'passcode_failure', 'passcode_locked', 'passcode_changed', 'passcode_reset',
  'passkey_success', 'passkey_failure', 'passkey_added', 'passkey_removed',
  'signed_out', 'signed_out_everywhere', 'device_revoked', 'token_created', 'token_revoked'));

-- How long out of sight before the app asks for the passcode: 0 is at once, null is never.
alter table public.sp_settings drop constraint if exists sp_settings_lock_chk;
alter table public.sp_settings add constraint sp_settings_lock_chk
  check (lock_after_minutes is null or lock_after_minutes >= 0);
-- A day is no longer among the choices; an hour is the longest of them.
update public.sp_settings set lock_after_minutes = 60 where lock_after_minutes > 60;

-- The app is called Stellar. The import says so when a file is none of its own.
do $$
declare
  body text := pg_get_functiondef('public.sp_import(jsonb)'::regprocedure);
begin
  if position('Stellar Planner export' in body) > 0 then
    execute replace(body, 'Stellar Planner export', 'Stellar export');
  end if;
end $$;
